//! Équipe par code (feuille de route 0.58), relais : ntfy.sh (choix de Kevin, 2026-12-18).
//!
//! Un administrateur crée un code de 8 caractères (ex. K7M2-9QXP, sans 0/O/1/I). Le canal
//! ntfy est tiré du code (SHA-256) : seuls ceux qui ont le code peuvent le trouver. Un joueur
//! qui tape le code envoie une demande ; l'administrateur l'accepte ou la refuse. Ensuite,
//! chacun partage sa présence (en ligne / pause), son perso déclaré, et ses étapes de quête
//! validées par lui-même (jamais lues dans le jeu). Rien n'est envoyé au jeu.
//!
//! Limite honnête : ntfy.sh est un service public ; un message posté sur le canal par quelqu'un
//! qui connaît le code n'est pas signé. On n'accepte donc que les membres validés par l'admin.

use crate::{config, Etat};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

const SERVEUR: &str = "https://ntfy.sh";
/// Lettres et chiffres du code : sans 0, O, 1, I (faciles à confondre).
pub const ALPHABET: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const FICHIER: &str = "equipe.json";
/// Un membre sans nouvelle depuis ce temps est « hors ligne ».
pub const HORS_LIGNE_S: i64 = 150;
const PRESENCE_S: u64 = 60;
/// Blocage des essais répétés : 5 codes tentés au plus par tranche de 10 minutes.
const ESSAIS_MAX: usize = 5;
const ESSAIS_FENETRE_S: i64 = 600;

pub const MESSAGES_PREFABRIQUES: [&str; 8] = [
    "J'arrive !",
    "Je suis prêt.",
    "Pause 5 minutes.",
    "On lance le donjon ?",
    "Besoin d'aide ici.",
    "Je dois partir, à plus !",
    "Attendez-moi au zaap.",
    "Bien joué l'équipe !",
];

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Membre {
    pub id: String,
    pub nom: String,
    #[serde(default)]
    pub perso: String,
    /// Dernière nouvelle (horodatage du serveur ntfy, en secondes).
    #[serde(default)]
    pub vu: i64,
    #[serde(default)]
    pub pause: bool,
    /// Dernière étape validée par ce membre.
    #[serde(default)]
    pub etape: Option<Value>,
    /// Version de l'étape (jamais en arrière).
    #[serde(default)]
    pub version: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Equipe {
    pub code: String,
    pub moi: String,
    pub mon_nom: String,
    pub admin: String,
    /// true : ma demande a été acceptée (toujours vrai pour l'admin).
    pub accepte: bool,
    pub membres: Vec<Membre>,
    /// Demandes en attente (vues par l'admin seulement).
    #[serde(default)]
    pub demandes: Vec<Membre>,
    #[serde(default)]
    pub pause: bool,
    /// Fin de validité du code pour les nouvelles demandes (0 = sans limite).
    #[serde(default)]
    pub expire: i64,
    #[serde(default = "limite_par_defaut")]
    pub limite: usize,
    #[serde(default)]
    pub ma_version: u64,
    /// Dernier message lu (id ntfy) pour reprendre sans doublon après reconnexion.
    #[serde(default)]
    pub dernier_id: String,
    #[serde(default)]
    pub essais: Vec<i64>,
    /// Derniers messages reçus (rendez-vous, aide, messages préfabriqués).
    #[serde(default)]
    pub fil: Vec<Value>,
}

fn limite_par_defaut() -> usize {
    8
}

/// Code au format XXXX-XXXX à partir de 8 octets aléatoires.
pub fn code_depuis(octets: &[u8; 8]) -> String {
    let l: String = octets.iter().map(|b| ALPHABET[(*b as usize) % ALPHABET.len()] as char).collect();
    format!("{}-{}", &l[..4], &l[4..])
}

pub fn nouveau_code() -> String {
    let mut o = [0u8; 8];
    getrandom::getrandom(&mut o).expect("hasard du système");
    code_depuis(&o)
}

pub fn nouvel_id() -> String {
    let mut o = [0u8; 6];
    getrandom::getrandom(&mut o).expect("hasard du système");
    o.iter().map(|b| format!("{b:02x}")).collect()
}

/// Code tapé par le joueur, remis au propre (espaces, minuscules, tiret oublié). None = invalide.
pub fn normaliser_code(t: &str) -> Option<String> {
    let l: String = t.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect();
    if l.len() != 8 || !l.bytes().all(|b| ALPHABET.contains(&b)) {
        return None;
    }
    Some(format!("{}-{}", &l[..4], &l[4..]))
}

/// Canal ntfy du code (personne ne peut deviner le code à partir du canal).
pub fn canal(code: &str) -> String {
    let h = Sha256::digest(format!("kompagnon-equipe:{code}").as_bytes());
    let hex: String = h.iter().take(12).map(|b| format!("{b:02x}")).collect();
    format!("kmp-eq-{hex}")
}

/// Blocage des essais répétés : true si un nouvel essai est permis (et le compte).
pub fn essai_permis(essais: &mut Vec<i64>, maintenant: i64) -> bool {
    essais.retain(|t| maintenant - t < ESSAIS_FENETRE_S);
    if essais.len() >= ESSAIS_MAX {
        return false;
    }
    essais.push(maintenant);
    true
}

impl Equipe {
    pub fn est_admin(&self) -> bool {
        !self.moi.is_empty() && self.moi == self.admin
    }
    fn membre(&mut self, id: &str) -> Option<&mut Membre> {
        self.membres.iter_mut().find(|m| m.id == id)
    }
    fn est_membre(&self, id: &str) -> bool {
        self.membres.iter().any(|m| m.id == id)
    }
    fn noter_fil(&mut self, v: Value) {
        self.fil.push(v);
        let n = self.fil.len();
        if n > 30 {
            self.fil.drain(..n - 30);
        }
    }

    /// Applique un message reçu du canal. Renvoie les messages à renvoyer (admin) et si
    /// l'état a changé. `temps` : horodatage du serveur ntfy.
    pub fn appliquer(&mut self, m: &Value, temps: i64) -> (Vec<Value>, bool) {
        let de = m["de"].as_str().unwrap_or("").to_string();
        let t = m["t"].as_str().unwrap_or("");
        let mut reponses = Vec::new();
        if de.is_empty() || de == self.moi {
            return (reponses, false);
        }
        match t {
            "demande" => {
                if !self.est_admin() || self.est_membre(&de) {
                    return (reponses, false);
                }
                if self.expire > 0 && temps > self.expire {
                    reponses.push(json!({ "t": "refuse", "de": self.moi, "id": de, "raison": "code expiré" }));
                    return (reponses, false);
                }
                if self.membres.len() >= self.limite {
                    reponses.push(json!({ "t": "refuse", "de": self.moi, "id": de, "raison": "équipe complète" }));
                    return (reponses, false);
                }
                if self.demandes.iter().any(|d| d.id == de) || self.demandes.len() >= 10 {
                    return (reponses, false);
                }
                self.demandes.push(Membre { id: de, nom: texte_court(&m["nom"], 24), perso: texte_court(&m["perso"], 24), vu: temps, ..Default::default() });
                (reponses, true)
            }
            "accepte" | "liste" => {
                // Seul l'admin connu (ou, pour un nouveau venu, celui qui l'accepte) fait foi.
                if !self.admin.is_empty() && de != self.admin {
                    return (reponses, false);
                }
                // Pas encore accepté : seul « accepte » qui me nomme compte.
                if !self.accepte && !(t == "accepte" && m["id"].as_str() == Some(self.moi.as_str())) {
                    return (reponses, false);
                }
                if self.admin.is_empty() {
                    self.admin = de.clone();
                }
                if m["id"].as_str() == Some(self.moi.as_str()) {
                    self.accepte = true;
                }
                if let Some(l) = m["membres"].as_array() {
                    let anciens = std::mem::take(&mut self.membres);
                    for v in l {
                        let id = v["id"].as_str().unwrap_or("").to_string();
                        if id.is_empty() {
                            continue;
                        }
                        let mut n = anciens.iter().find(|a| a.id == id).cloned().unwrap_or_default();
                        n.id = id;
                        n.nom = texte_court(&v["nom"], 24);
                        if n.perso.is_empty() {
                            n.perso = texte_court(&v["perso"], 24);
                        }
                        self.membres.push(n);
                    }
                }
                if self.accepte && !self.est_membre(&self.moi.clone()) {
                    // Retiré de la liste par l'admin : on n'est plus dans l'équipe.
                    self.accepte = false;
                }
                (reponses, true)
            }
            "refuse" if m["id"].as_str() == Some(self.moi.as_str()) && !self.accepte => {
                self.noter_fil(json!({ "t": "refuse", "raison": m["raison"], "temps": temps }));
                (reponses, true)
            }
            "expulse" if de == self.admin => {
                let id = m["id"].as_str().unwrap_or("");
                if id == self.moi {
                    self.accepte = false;
                    self.membres.clear();
                    self.noter_fil(json!({ "t": "expulse", "temps": temps }));
                } else {
                    self.membres.retain(|x| x.id != id);
                }
                (reponses, true)
            }
            "regen" if de == self.admin && self.accepte => {
                if let Some(c) = m["code"].as_str().and_then(normaliser_code) {
                    self.code = c;
                    self.dernier_id.clear();
                }
                (reponses, true)
            }
            "presence" | "etape" | "msg" | "rdv" | "aide" | "marque" | "quitte" => {
                if !self.accepte || !self.est_membre(&de) {
                    return (reponses, false);
                }
                let m2 = m.clone();
                let membre = self.membre(&de).unwrap();
                membre.vu = membre.vu.max(temps);
                match t {
                    "presence" => {
                        membre.pause = m2["pause"].as_bool().unwrap_or(false);
                        if let Some(p) = m2["perso"].as_str() {
                            membre.perso = p.chars().take(24).collect();
                        }
                    }
                    "etape" => {
                        let v = m2["version"].as_u64().unwrap_or(0);
                        // Jamais en arrière : une version plus ancienne (message en retard) est ignorée.
                        if v <= membre.version {
                            return (reponses, false);
                        }
                        membre.version = v;
                        let mut e = m2["etape"].clone();
                        if let Some(o) = e.as_object_mut() {
                            o.insert("temps".into(), json!(temps));
                            o.insert("event_id".into(), m2["event_id"].clone());
                        }
                        membre.etape = Some(e);
                    }
                    "quitte" => {
                        self.membres.retain(|x| x.id != de);
                        if self.est_admin() {
                            reponses.push(self.message_liste());
                        }
                    }
                    _ => {
                        let nom = membre.nom.clone();
                        let mut f = m2.clone();
                        if let Some(o) = f.as_object_mut() {
                            o.insert("nom".into(), json!(nom));
                            o.insert("temps".into(), json!(temps));
                        }
                        self.noter_fil(f);
                    }
                }
                (reponses, true)
            }
            _ => (reponses, false),
        }
    }

    pub fn message_liste(&self) -> Value {
        let l: Vec<Value> = self.membres.iter().map(|m| json!({ "id": m.id, "nom": m.nom, "perso": m.perso })).collect();
        json!({ "t": "liste", "de": self.moi, "membres": l })
    }

    /// L'admin accepte une demande : le membre rejoint la liste, envoyée à tous.
    pub fn accepter(&mut self, id: &str) -> Option<Value> {
        let i = self.demandes.iter().position(|d| d.id == id)?;
        let d = self.demandes.remove(i);
        if self.membres.len() >= self.limite {
            return None;
        }
        self.membres.push(d);
        let mut l = self.message_liste();
        l["t"] = json!("accepte");
        l["id"] = json!(id);
        Some(l)
    }

    /// État pour l'interface : présence calculée à l'instant `maintenant`.
    pub fn vue(&self, maintenant: i64) -> Value {
        let membres: Vec<Value> = self
            .membres
            .iter()
            .map(|m| {
                let presence = if m.id == self.moi {
                    if self.pause { "pause" } else { "en_ligne" }
                } else if maintenant - m.vu > HORS_LIGNE_S {
                    "hors_ligne"
                } else if m.pause {
                    "pause"
                } else {
                    "en_ligne"
                };
                json!({ "id": m.id, "nom": m.nom, "perso": m.perso, "presence": presence, "etape": m.etape, "admin": m.id == self.admin, "moi": m.id == self.moi })
            })
            .collect();
        json!({
            "actif": !self.code.is_empty(),
            "code": if self.est_admin() || self.accepte { self.code.clone() } else { String::new() },
            "admin": self.est_admin(),
            "accepte": self.accepte,
            "en_attente": !self.code.is_empty() && !self.accepte,
            "pause": self.pause,
            "expire": self.expire,
            "limite": self.limite,
            "membres": membres,
            "demandes": self.demandes.iter().map(|d| json!({ "id": d.id, "nom": d.nom, "perso": d.perso })).collect::<Vec<_>>(),
            "fil": self.fil,
            "prefabriques": MESSAGES_PREFABRIQUES,
        })
    }
}

fn texte_court(v: &Value, n: usize) -> String {
    v.as_str().unwrap_or("").chars().filter(|c| !c.is_control()).take(n).collect()
}

fn maintenant() -> i64 {
    chrono::Utc::now().timestamp()
}

// ---------- État, fichier, relais ----------

#[derive(Default)]
pub struct EtatEquipe {
    pub equipe: Mutex<Equipe>,
    /// Change à chaque nouveau canal : l'écoute en cours s'arrête d'elle-même.
    pub generation: Mutex<u64>,
}

fn sauver(app: &AppHandle, e: &Equipe) {
    let _ = config::ecrire_json(app, FICHIER, &serde_json::to_value(e).unwrap_or(Value::Null));
}

fn publier_vue(app: &AppHandle) {
    let v = app.state::<EtatEquipe>().equipe.lock().unwrap().vue(maintenant());
    let _ = app.emit("equipe-maj", v);
}

async fn envoyer(app: &AppHandle, code: &str, message: &Value) -> Result<(), String> {
    let client = app.state::<Etat>().http.clone();
    let corps = json!({ "topic": canal(code), "message": message.to_string() });
    let r = client.post(SERVEUR).json(&corps).timeout(Duration::from_secs(15)).send().await.map_err(|e| format!("Relais injoignable : {e}"))?;
    if r.status().is_success() {
        Ok(())
    } else {
        Err(format!("Le relais a refusé le message (code {})", r.status().as_u16()))
    }
}

async fn envoyer_depuis_etat(app: &AppHandle, mut message: Value) -> Result<(), String> {
    let (code, moi) = {
        let st_e = app.state::<EtatEquipe>();
        let e = st_e.equipe.lock().unwrap();
        (e.code.clone(), e.moi.clone())
    };
    if code.is_empty() {
        return Err("Pas d'équipe active.".into());
    }
    message["de"] = json!(moi);
    envoyer(app, &code, &message).await
}

/// Relance l'écoute du canal (nouveau code, reprise après pause…).
fn relancer_ecoute(app: &AppHandle) {
    let generation = {
        let st_g = app.state::<EtatEquipe>();
        let mut g = st_g.generation.lock().unwrap();
        *g += 1;
        *g
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move { ecouter(app, generation).await });
}

async fn ecouter(app: AppHandle, generation: u64) {
    let mut attente = 5u64;
    loop {
        if *app.state::<EtatEquipe>().generation.lock().unwrap() != generation {
            return;
        }
        let (code, depuis) = {
            let st_e = app.state::<EtatEquipe>();
            let e = st_e.equipe.lock().unwrap();
            (e.code.clone(), if e.dernier_id.is_empty() { "12h".to_string() } else { e.dernier_id.clone() })
        };
        if code.is_empty() {
            return;
        }
        let url = format!("{SERVEUR}/{}/json?since={depuis}", canal(&code));
        let client = app.state::<Etat>().http.clone();
        match client.get(&url).timeout(Duration::from_secs(6 * 3600)).send().await {
            Ok(mut r) if r.status().is_success() => {
                attente = 5;
                let mut reste = String::new();
                while let Ok(Some(morceau)) = r.chunk().await {
                    if *app.state::<EtatEquipe>().generation.lock().unwrap() != generation {
                        return;
                    }
                    reste.push_str(&String::from_utf8_lossy(&morceau));
                    while let Some(i) = reste.find('\n') {
                        let ligne: String = reste.drain(..=i).collect();
                        traiter_ligne(&app, &ligne).await;
                    }
                }
            }
            _ => attente = (attente * 2).min(300),
        }
        tokio::time::sleep(Duration::from_secs(attente)).await;
    }
}

async fn traiter_ligne(app: &AppHandle, ligne: &str) {
    let Ok(v) = serde_json::from_str::<Value>(ligne.trim()) else { return };
    if v["event"] != "message" {
        return;
    }
    let Ok(m) = serde_json::from_str::<Value>(v["message"].as_str().unwrap_or("")) else { return };
    let temps = v["time"].as_i64().unwrap_or_else(maintenant);
    let (reponses, change, code) = {
        let st_e = app.state::<EtatEquipe>();
        let mut e = st_e.equipe.lock().unwrap();
        if let Some(id) = v["id"].as_str() {
            e.dernier_id = id.to_string();
        }
        let code_avant = e.code.clone();
        let (r, c) = e.appliquer(&m, temps);
        sauver(app, &e);
        (r, c, if e.code != code_avant { Some(e.code.clone()) } else { None })
    };
    for r in reponses {
        let _ = envoyer_depuis_etat(app, r).await;
    }
    if change {
        publier_vue(app);
        if matches!(m["t"].as_str(), Some("msg" | "rdv" | "aide" | "marque")) {
            let _ = app.emit("equipe-message", &m);
        }
    }
    if code.is_some() {
        relancer_ecoute(app);
    }
}

/// Au lancement : reprend l'équipe enregistrée, écoute le canal, présence toutes les 60 s.
pub fn demarrer(app: &AppHandle) {
    let e: Equipe = config::lire_json(app, FICHIER).and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default();
    let actif = !e.code.is_empty();
    *app.state::<EtatEquipe>().equipe.lock().unwrap() = e;
    if actif {
        relancer_ecoute(app);
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(PRESENCE_S)).await;
            let message = {
                let st_e = app.state::<EtatEquipe>();
                let e = st_e.equipe.lock().unwrap();
                if e.code.is_empty() || !e.accepte || e.pause {
                    None
                } else {
                    Some(json!({ "t": "presence", "pause": false, "perso": perso_declare(&e) }))
                }
            };
            if let Some(m) = message {
                let _ = envoyer_depuis_etat(&app, m).await;
            }
            publier_vue(&app); // présences recalculées (hors ligne après 150 s)
        }
    });
}

fn perso_declare(e: &Equipe) -> String {
    e.membres.iter().find(|m| m.id == e.moi).map(|m| m.perso.clone()).unwrap_or_default()
}

// ---------- Commandes ----------

#[tauri::command]
pub fn equipe_etat(etat: State<'_, EtatEquipe>) -> Value {
    etat.equipe.lock().unwrap().vue(maintenant())
}

/// Crée une équipe dont je suis l'administrateur. duree_h = 0 : code sans limite de temps.
#[tauri::command]
pub async fn equipe_creer(app: AppHandle, nom: String, perso: String, duree_h: i64, limite: usize) -> Result<Value, String> {
    let nom = nom.trim().chars().take(24).collect::<String>();
    if nom.is_empty() {
        return Err("Donne un nom (ton pseudo) pour l'équipe.".into());
    }
    let moi = nouvel_id();
    let e = Equipe {
        code: nouveau_code(),
        moi: moi.clone(),
        mon_nom: nom.clone(),
        admin: moi.clone(),
        accepte: true,
        membres: vec![Membre { id: moi, nom, perso: perso.chars().take(24).collect(), vu: maintenant(), ..Default::default() }],
        expire: if duree_h > 0 { maintenant() + duree_h * 3600 } else { 0 },
        limite: limite.clamp(2, 32),
        ..Default::default()
    };
    sauver(&app, &e);
    *app.state::<EtatEquipe>().equipe.lock().unwrap() = e;
    relancer_ecoute(&app);
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

/// Rejoint une équipe avec son code : la demande part chez l'administrateur.
#[tauri::command]
pub async fn equipe_rejoindre(app: AppHandle, code: String, nom: String, perso: String) -> Result<Value, String> {
    let code = normaliser_code(&code).ok_or("Code invalide : 8 caractères, ex. K7M2-9QXP (pas de 0, O, 1 ni I).")?;
    let nom = nom.trim().chars().take(24).collect::<String>();
    if nom.is_empty() {
        return Err("Donne ton pseudo pour que l'admin te reconnaisse.".into());
    }
    let essais = {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        if !e.code.is_empty() && e.accepte {
            return Err("Tu es déjà dans une équipe : quitte-la d'abord (une seule équipe à la fois).".into());
        }
        let mut essais = std::mem::take(&mut e.essais);
        if !essai_permis(&mut essais, maintenant()) {
            e.essais = essais;
            return Err("Trop d'essais de code : attends 10 minutes.".into());
        }
        essais
    };
    let moi = nouvel_id();
    let e = Equipe { code: code.clone(), moi: moi.clone(), mon_nom: nom.clone(), essais, limite: limite_par_defaut(), ..Default::default() };
    sauver(&app, &e);
    *app.state::<EtatEquipe>().equipe.lock().unwrap() = e;
    relancer_ecoute(&app);
    envoyer(&app, &code, &json!({ "t": "demande", "de": moi, "nom": nom, "perso": perso.chars().take(24).collect::<String>() })).await?;
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

#[tauri::command]
pub async fn equipe_accepter(app: AppHandle, id: String, oui: bool) -> Result<Value, String> {
    let message = {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        if !e.est_admin() {
            return Err("Seul l'administrateur valide les demandes.".into());
        }
        let m = if oui {
            e.accepter(&id).ok_or("Demande introuvable, ou équipe complète.")?
        } else {
            e.demandes.retain(|d| d.id != id);
            json!({ "t": "refuse", "id": id, "raison": "refusé par l'admin" })
        };
        sauver(&app, &e);
        m
    };
    envoyer_depuis_etat(&app, message).await?;
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

#[tauri::command]
pub async fn equipe_expulser(app: AppHandle, id: String) -> Result<Value, String> {
    let liste = {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        if !e.est_admin() || id == e.moi {
            return Err("Seul l'administrateur peut retirer un autre membre.".into());
        }
        e.membres.retain(|m| m.id != id);
        sauver(&app, &e);
        e.message_liste()
    };
    envoyer_depuis_etat(&app, json!({ "t": "expulse", "id": id })).await?;
    envoyer_depuis_etat(&app, liste).await?;
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

/// Nouveau code (l'ancien ne permet plus d'entrer) : les membres suivent tout seuls.
#[tauri::command]
pub async fn equipe_regenerer(app: AppHandle, duree_h: i64) -> Result<Value, String> {
    let (ancien, nouveau) = {
        let st = app.state::<EtatEquipe>();
        let e = st.equipe.lock().unwrap();
        if !e.est_admin() {
            return Err("Seul l'administrateur change le code.".into());
        }
        (e.code.clone(), nouveau_code())
    };
    envoyer(&app, &ancien, &json!({ "t": "regen", "de": app.state::<EtatEquipe>().equipe.lock().unwrap().moi, "code": nouveau })).await?;
    {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        e.code = nouveau;
        e.dernier_id.clear();
        e.expire = if duree_h > 0 { maintenant() + duree_h * 3600 } else { 0 };
        sauver(&app, &e);
    }
    relancer_ecoute(&app);
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

#[tauri::command]
pub async fn equipe_quitter(app: AppHandle) -> Result<Value, String> {
    let actif = app.state::<EtatEquipe>().equipe.lock().unwrap().accepte;
    if actif {
        let _ = envoyer_depuis_etat(&app, json!({ "t": "quitte" })).await;
    }
    {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        let essais = std::mem::take(&mut e.essais);
        *e = Equipe { essais, ..Default::default() };
        sauver(&app, &e);
    }
    *app.state::<EtatEquipe>().generation.lock().unwrap() += 1;
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

/// « Pause du partage » : plus rien n'est envoyé (les autres te voient en pause).
#[tauri::command]
pub async fn equipe_pause(app: AppHandle, pause: bool) -> Result<Value, String> {
    let perso = {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        e.pause = pause;
        sauver(&app, &e);
        perso_declare(&e)
    };
    let _ = envoyer_depuis_etat(&app, json!({ "t": "presence", "pause": pause, "perso": perso })).await;
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

/// Perso déclaré par le joueur (pas lu dans le jeu).
#[tauri::command]
pub async fn equipe_perso(app: AppHandle, perso: String) -> Result<Value, String> {
    let perso: String = perso.chars().take(24).collect();
    let envoyer_ok = {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        let moi = e.moi.clone();
        if let Some(m) = e.membre(&moi) {
            m.perso = perso.clone();
        }
        sauver(&app, &e);
        e.accepte && !e.pause
    };
    if envoyer_ok {
        let _ = envoyer_depuis_etat(&app, json!({ "t": "presence", "pause": false, "perso": perso })).await;
    }
    publier_vue(&app);
    Ok(equipe_etat(app.state()))
}

/// Étape de quête validée PAR LE JOUEUR dans le guide (step_validated).
#[tauri::command]
pub async fn equipe_etape(app: AppHandle, etape: Value) -> Result<(), String> {
    let message = {
        let st = app.state::<EtatEquipe>();
        let mut e = st.equipe.lock().unwrap();
        if !e.accepte || e.pause {
            return Ok(());
        }
        e.ma_version += 1;
        let v = e.ma_version;
        let moi = e.moi.clone();
        if let Some(m) = e.membre(&moi) {
            m.version = v;
            m.etape = Some(etape.clone());
        }
        sauver(&app, &e);
        json!({ "t": "etape", "event_id": nouvel_id(), "version": v, "etape": etape })
    };
    envoyer_depuis_etat(&app, message).await
}

/// Message préfabriqué, rendez-vous ([x, y]) ou demande d'aide.
#[tauri::command]
pub async fn equipe_message(app: AppHandle, genre: String, texte: Option<String>, x: Option<i64>, y: Option<i64>) -> Result<(), String> {
    let m = match genre.as_str() {
        "msg" => {
            let t = texte.unwrap_or_default();
            if !MESSAGES_PREFABRIQUES.contains(&t.as_str()) {
                return Err("Message inconnu.".into());
            }
            json!({ "t": "msg", "texte": t })
        }
        "rdv" => json!({ "t": "rdv", "x": x.ok_or("Position du rendez-vous manquante.")?, "y": y.ok_or("Position du rendez-vous manquante.")? }),
        "aide" => json!({ "t": "aide", "x": x, "y": y }),
        // Marqueur partagé depuis la mini-map (0.59) : une case à montrer aux autres.
        "marque" => json!({ "t": "marque", "x": x.ok_or("Case manquante.")?, "y": y.ok_or("Case manquante.")?,
            "texte": texte.unwrap_or_default().chars().filter(|c| !c.is_control()).take(40).collect::<String>() }),
        _ => return Err("Genre de message inconnu.".into()),
    };
    {
        let st_e = app.state::<EtatEquipe>();
        let e = st_e.equipe.lock().unwrap();
        if !e.accepte || e.pause {
            return Err("Partage en pause ou pas d'équipe.".into());
        }
    }
    envoyer_depuis_etat(&app, m).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn admin() -> Equipe {
        Equipe {
            code: "K7M2-9QXP".into(),
            moi: "a".into(),
            mon_nom: "Kevin".into(),
            admin: "a".into(),
            accepte: true,
            membres: vec![Membre { id: "a".into(), nom: "Kevin".into(), ..Default::default() }],
            limite: 3,
            ..Default::default()
        }
    }

    #[test]
    fn codes() {
        let c = code_depuis(&[0, 1, 2, 3, 4, 5, 6, 31]);
        assert_eq!(c, "2345-678Z");
        assert!(!c.contains(['0', 'O', '1', 'I']));
        assert_eq!(normaliser_code(" k7m2 9qxp "), Some("K7M2-9QXP".into()));
        assert_eq!(normaliser_code("K7M2-9QX0"), None, "0 interdit");
        assert_eq!(normaliser_code("K7M2-9QX"), None);
        let n = nouveau_code();
        assert_eq!(normaliser_code(&n), Some(n.clone()));
        assert_ne!(canal("K7M2-9QXP"), canal("K7M2-9QXQ"));
        assert!(canal("K7M2-9QXP").starts_with("kmp-eq-") && !canal("K7M2-9QXP").contains("K7M2"));
    }

    #[test]
    fn essais_bloques() {
        let mut e = Vec::new();
        for i in 0..5 {
            assert!(essai_permis(&mut e, 1000 + i));
        }
        assert!(!essai_permis(&mut e, 1100), "6e essai en 10 min refusé");
        assert!(essai_permis(&mut e, 1700), "possible après 10 min");
    }

    #[test]
    fn demande_acceptee_par_l_admin() {
        let mut a = admin();
        let (r, c) = a.appliquer(&json!({ "t": "demande", "de": "b", "nom": "Lou", "perso": "Eni" }), 10);
        assert!(r.is_empty() && c && a.demandes.len() == 1);
        let m = a.accepter("b").unwrap();
        assert_eq!(a.membres.len(), 2);
        // Côté du nouveau venu.
        let mut b = Equipe { code: "K7M2-9QXP".into(), moi: "b".into(), ..Default::default() };
        let (_, c) = b.appliquer(&m, 11);
        assert!(c && b.accepte && b.admin == "a" && b.membres.len() == 2);
        assert_eq!(b.vue(11)["code"], "K7M2-9QXP");
    }

    #[test]
    fn limite_et_expiration() {
        let mut a = admin();
        a.limite = 1;
        let (r, _) = a.appliquer(&json!({ "t": "demande", "de": "b", "nom": "Lou" }), 10);
        assert_eq!(r[0]["raison"], "équipe complète");
        let mut a = admin();
        a.expire = 5;
        let (r, _) = a.appliquer(&json!({ "t": "demande", "de": "b", "nom": "Lou" }), 10);
        assert_eq!(r[0]["raison"], "code expiré");
    }

    #[test]
    fn intrus_ignore() {
        let mut a = admin();
        // Quelqu'un qui n'est pas membre ne peut ni poster d'étape ni se faire passer pour l'admin.
        let (_, c) = a.appliquer(&json!({ "t": "etape", "de": "x", "version": 1, "etape": {} }), 10);
        assert!(!c);
        let mut b = Equipe { code: "C".into(), moi: "b".into(), admin: "a".into(), accepte: true, membres: vec![Membre { id: "a".into(), ..Default::default() }, Membre { id: "b".into(), ..Default::default() }], ..Default::default() };
        let (_, c) = b.appliquer(&json!({ "t": "expulse", "de": "x", "id": "b" }), 10);
        assert!(!c && b.accepte);
        let (_, c) = b.appliquer(&json!({ "t": "expulse", "de": "a", "id": "b" }), 11);
        assert!(c && !b.accepte, "expulsé par le vrai admin");
    }

    #[test]
    fn etapes_jamais_en_arriere() {
        let mut a = admin();
        a.membres.push(Membre { id: "b".into(), nom: "Lou".into(), ..Default::default() });
        let (_, c) = a.appliquer(&json!({ "t": "etape", "de": "b", "version": 2, "event_id": "e2", "etape": { "quete": "Q", "etape": 3 } }), 20);
        assert!(c);
        let (_, c) = a.appliquer(&json!({ "t": "etape", "de": "b", "version": 1, "event_id": "e1", "etape": { "quete": "Q", "etape": 2 } }), 21);
        assert!(!c, "version plus ancienne ignorée");
        let b = a.membres.iter().find(|m| m.id == "b").unwrap();
        assert_eq!(b.etape.as_ref().unwrap()["etape"], 3);
        assert_eq!(b.etape.as_ref().unwrap()["temps"], 20, "horodatage du serveur");
    }

    #[test]
    fn presence_et_hors_ligne() {
        let mut a = admin();
        a.membres.push(Membre { id: "b".into(), nom: "Lou".into(), ..Default::default() });
        a.appliquer(&json!({ "t": "presence", "de": "b", "pause": true, "perso": "Eni" }), 100);
        let v = a.vue(120);
        assert_eq!(v["membres"][1]["presence"], "pause");
        assert_eq!(v["membres"][1]["perso"], "Eni");
        assert_eq!(a.vue(100 + HORS_LIGNE_S + 1)["membres"][1]["presence"], "hors_ligne");
    }

    #[test]
    fn marqueur_partage_dans_le_fil() {
        let mut a = admin();
        a.membres.push(Membre { id: "b".into(), nom: "Lou".into(), ..Default::default() });
        let (_, c) = a.appliquer(&json!({ "t": "marque", "de": "b", "x": 4, "y": -7, "texte": "Archi ici" }), 50);
        assert!(c);
        assert_eq!((a.fil[0]["nom"].as_str(), a.fil[0]["x"].as_i64()), (Some("Lou"), Some(4)));
    }

    #[test]
    fn regeneration_suivie_par_les_membres() {
        let mut b = Equipe { code: "AAAA-AAAA".into(), moi: "b".into(), admin: "a".into(), accepte: true, membres: vec![Membre { id: "b".into(), ..Default::default() }], dernier_id: "x".into(), ..Default::default() };
        b.appliquer(&json!({ "t": "regen", "de": "a", "code": "BBBB-BBBB" }), 1);
        assert_eq!((b.code.as_str(), b.dernier_id.as_str()), ("BBBB-BBBB", ""));
    }
}
