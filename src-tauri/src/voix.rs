//! Voix naturelles pour la narration du guide.
//!
//! WebView2 (le moteur d'affichage de Kompagnon) ne propose que les voix Windows classiques,
//! qui sonnent robotiques. Les voix « Natural » (Ariane, Denise, Henri…) sont des voix en ligne
//! de Microsoft : c'est le même service que la « Lecture à voix haute » de Microsoft Edge.
//! Ici, Kompagnon demande directement à ce service de lire le texte, reçoit un petit MP3, et
//! le guide le joue. Si le service ne répond pas (pas d'Internet, service changé…), le guide
//! retombe sur les voix Windows.
//!
//! Rien n'est lu ni envoyé au jeu : seul le texte de l'étape part chez Microsoft.

use std::collections::hash_map::RandomState;
use std::collections::VecDeque;
use std::hash::{BuildHasher, Hasher};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use tungstenite::client::IntoClientRequest;
use tungstenite::http::header::{HeaderValue, CACHE_CONTROL, COOKIE, ORIGIN, PRAGMA, USER_AGENT};
use tungstenite::Message;

use crate::voix_drm;

const HOTE: &str = "speech.platform.bing.com";
const URL_WSS: &str = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const VERSION_GEC: &str = "2-143.0.3650.75";
const NAVIGATEUR: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const ORIGINE: &str = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold";
/// Voix utilisée si rien n'est choisi : Ariane, la voix validée par Kevin.
pub const VOIX_PAR_DEFAUT: &str = "fr-CH-ArianeNeural";
/// Un texte d'étape fait rarement plus de quelques centaines de caractères.
const LONGUEUR_MAX: usize = 3000;
const ATTENTE: Duration = Duration::from_secs(15);

/// Décalage d'horloge (secondes) appris du serveur si l'horloge du PC n'est pas à l'heure :
/// le jeton change toutes les 5 minutes, une horloge très décalée serait refusée.
static DECALAGE: AtomicI64 = AtomicI64::new(0);

/// Derniers textes lus (texte + voix → MP3 en base64) : « Relire » est instantané.
static CACHE: OnceLock<Mutex<VecDeque<(String, String)>>> = OnceLock::new();
const TAILLE_CACHE: usize = 24;

/// Accepte « fr-CH-ArianeNeural » (forme courte) et renvoie le nom complet attendu par le service.
pub fn nom_complet(voix: &str) -> Option<String> {
    let v = voix.trim();
    if v.is_empty() || v.len() > 80 || !v.ends_with("Neural") || !v.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let morceaux: Vec<&str> = v.split('-').collect();
    if morceaux.len() < 3 {
        return None;
    }
    let nom = morceaux[morceaux.len() - 1];
    let region = morceaux[..morceaux.len() - 1].join("-");
    Some(format!("Microsoft Server Speech Text to Speech Voice ({region}, {nom})"))
}

/// Échappe le texte pour le SSML (XML) et retire les caractères que le service refuse.
pub fn texte_ssml(texte: &str) -> String {
    let mut s = String::with_capacity(texte.len() + 16);
    for c in texte.chars().take(LONGUEUR_MAX) {
        match c {
            '&' => s.push_str("&amp;"),
            '<' => s.push_str("&lt;"),
            '>' => s.push_str("&gt;"),
            '"' => s.push_str("&quot;"),
            '\'' => s.push_str("&apos;"),
            '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}' => s.push(' '),
            _ => s.push(c),
        }
    }
    s
}

fn hasard_hex() -> String {
    let mut h = RandomState::new().build_hasher();
    h.write_u128(SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos());
    let a = h.finish();
    let mut h2 = RandomState::new().build_hasher();
    h2.write_u64(a);
    format!("{:016X}{:016X}", a, h2.finish())
}

/// Heure au format JavaScript, comme l'envoie Edge.
fn horodatage() -> String {
    chrono::Utc::now().format("%a %b %d %Y %H:%M:%S GMT+0000 (Coordinated Universal Time)").to_string()
}

fn jeton() -> String {
    let maintenant = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64;
    let secondes = (maintenant + DECALAGE.load(Ordering::Relaxed) + 11_644_473_600).max(0) as u128;
    let secondes = secondes - secondes % 300;
    voix_drm::generate_sec_ms_gec_v2(secondes * 10_000_000)
}

fn config_tls() -> Arc<rustls::ClientConfig> {
    static CONFIG: OnceLock<Arc<rustls::ClientConfig>> = OnceLock::new();
    CONFIG
        .get_or_init(|| {
            let mut racines = rustls::RootCertStore::empty();
            racines.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            #[allow(deprecated)]
            let fournisseur = rustls::crypto::ring::default_provider();
            let c = rustls::ClientConfig::builder_with_provider(Arc::new(fournisseur))
                .with_safe_default_protocol_versions()
                .expect("TLS")
                .with_root_certificates(racines)
                .with_no_client_auth();
            Arc::new(c)
        })
        .clone()
}

enum Echec {
    /// Le serveur refuse le jeton : on corrige l'horloge et on réessaie une fois.
    Horloge(i64),
    Autre(String),
}

fn une_tentative(texte: &str, voix: &str) -> Result<Vec<u8>, Echec> {
    let t0 = Instant::now();
    let note = |quoi: &str| journal(format!("{:>6} ms  {quoi}", t0.elapsed().as_millis()));
    let url = format!("{URL_WSS}&ConnectionId={}&Sec-MS-GEC={}&Sec-MS-GEC-Version={VERSION_GEC}", hasard_hex().to_lowercase(), jeton());
    let mut req = url.into_client_request().map_err(|e| Echec::Autre(e.to_string()))?;
    let h = req.headers_mut();
    h.insert(PRAGMA, HeaderValue::from_static("no-cache"));
    h.insert(CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    h.insert(ORIGIN, HeaderValue::from_static(ORIGINE));
    h.insert(USER_AGENT, HeaderValue::from_static(NAVIGATEUR));
    h.insert("Accept-Language", HeaderValue::from_static("fr-FR,fr;q=0.9,en;q=0.8"));
    if let Ok(v) = HeaderValue::from_str(&format!("muid={};", hasard_hex())) {
        h.insert(COOKIE, v);
    }

    let mut adresses: Vec<_> = (HOTE, 443)
        .to_socket_addrs()
        .map_err(|e| Echec::Autre(format!("adresse introuvable ({e})")))?
        .collect();
    // IPv4 d'abord : certaines box ont un IPv6 lent ou cassé.
    adresses.sort_by_key(|a| a.is_ipv6());
    note(&format!("DNS : {} adresse(s)", adresses.len()));
    let mut tcp = None;
    let mut derniere = String::from("adresse introuvable");
    for a in adresses.iter().take(4) {
        match TcpStream::connect_timeout(a, Duration::from_secs(5)) {
            Ok(t) => { note(&format!("TCP {a}")); tcp = Some(t); break; }
            Err(e) => { note(&format!("TCP {a} raté : {e}")); derniere = format!("connexion impossible ({e})"); }
        }
    }
    let tcp = tcp.ok_or(Echec::Autre(derniere))?;
    let _ = tcp.set_nodelay(true);
    let _ = tcp.set_read_timeout(Some(ATTENTE));
    let _ = tcp.set_write_timeout(Some(ATTENTE));
    let nom = rustls::pki_types::ServerName::try_from(HOTE).map_err(|e| Echec::Autre(e.to_string()))?;
    let tls = rustls::ClientConnection::new(config_tls(), nom).map_err(|e| Echec::Autre(e.to_string()))?;
    let flux = rustls::StreamOwned::new(tls, tcp);

    let (mut ws, _) = match tungstenite::client(req, flux) {
        Ok(x) => x,
        Err(tungstenite::HandshakeError::Failure(tungstenite::Error::Http(rep))) => {
            let code = rep.status().as_u16();
            if code == 403 {
                if let Some(date) = rep.headers().get("Date").and_then(|d| d.to_str().ok()) {
                    if let Ok(serveur) = chrono::DateTime::parse_from_rfc2822(date) {
                        let ici = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64;
                        return Err(Echec::Horloge(serveur.timestamp() - ici));
                    }
                }
            }
            return Err(Echec::Autre(format!("le service a refusé (code {code})")));
        }
        Err(e) => return Err(Echec::Autre(e.to_string())),
    };
    note("TLS + WebSocket ouverts");

    let config = format!(
        "X-Timestamp:{}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{}\r\n",
        horodatage(),
        r#"{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}"#
    );
    ws.send(Message::Text(config.into())).map_err(|e| Echec::Autre(e.to_string()))?;
    let ssml = format!(
        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='{voix}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>{}</prosody></voice></speak>",
        texte_ssml(texte)
    );
    let demande = format!(
        "X-RequestId:{}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{}Z\r\nPath:ssml\r\n\r\n{ssml}",
        hasard_hex().to_lowercase(),
        horodatage()
    );
    ws.send(Message::Text(demande.into())).map_err(|e| Echec::Autre(e.to_string()))?;

    let debut = Instant::now();
    note("demande envoyée");
    let mut audio = Vec::new();
    loop {
        if debut.elapsed() > Duration::from_secs(30) {
            return Err(Echec::Autre("le service met trop de temps".into()));
        }
        match ws.read() {
            Ok(Message::Binary(b)) => {
                if audio.is_empty() && !extraire_audio(&b).is_empty() {
                    note("premier son reçu");
                }
                audio.extend_from_slice(extraire_audio(&b))
            }
            Ok(Message::Text(t)) => {
                if t.contains("Path:turn.end") {
                    break;
                }
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(e) => return Err(Echec::Autre(e.to_string())),
        }
    }
    note(&format!("fin : {} octets", audio.len()));
    let _ = ws.close(None);
    if audio.is_empty() {
        return Err(Echec::Autre("aucun son reçu".into()));
    }
    Ok(audio)
}

static JOURNAL: Mutex<Vec<String>> = Mutex::new(Vec::new());
fn journal(ligne: String) {
    if let Ok(mut j) = JOURNAL.lock() {
        if j.len() < 200 {
            j.push(ligne);
        }
    }
}

/// Morceau binaire : 2 octets = longueur de l'en-tête, puis l'en-tête (« Path:audio »…), puis le son.
pub fn extraire_audio(b: &[u8]) -> &[u8] {
    if b.len() < 2 {
        return &[];
    }
    let n = u16::from_be_bytes([b[0], b[1]]) as usize;
    if 2 + n > b.len() {
        return &[];
    }
    let entete = String::from_utf8_lossy(&b[2..2 + n]);
    if !entete.contains("Path:audio") {
        return &[];
    }
    &b[2 + n..]
}

/// Lit le texte avec une voix naturelle. Renvoie un MP3.
pub fn synthetiser(texte: &str, voix: &str) -> Result<Vec<u8>, String> {
    let complet = nom_complet(voix).ok_or_else(|| format!("voix inconnue : {voix}"))?;
    if texte.trim().is_empty() {
        return Err("rien à lire".into());
    }
    match une_tentative(texte, &complet) {
        Ok(a) => Ok(a),
        Err(Echec::Horloge(d)) => {
            DECALAGE.store(d, Ordering::Relaxed);
            une_tentative(texte, &complet).map_err(|e| match e {
                Echec::Horloge(_) => "le service a refusé la demande".to_string(),
                Echec::Autre(m) => m,
            })
        }
        Err(Echec::Autre(m)) => Err(m),
    }
}

/// Commande du guide : MP3 en base64 (avec petit cache pour « Relire »).
#[tauri::command]
pub async fn lire_voix_naturelle(texte: String, voix: Option<String>) -> Result<String, String> {
    let voix = voix.filter(|v| !v.trim().is_empty()).unwrap_or_else(|| VOIX_PAR_DEFAUT.to_string());
    let cle = format!("{voix}\u{1}{texte}");
    let cache = CACHE.get_or_init(|| Mutex::new(VecDeque::new()));
    if let Ok(c) = cache.lock() {
        if let Some((_, b)) = c.iter().find(|(k, _)| *k == cle) {
            return Ok(b.clone());
        }
    }
    let (t, v) = (texte.clone(), voix.clone());
    let mp3 = tauri::async_runtime::spawn_blocking(move || synthetiser(&t, &v))
        .await
        .map_err(|e| e.to_string())??;
    let b64 = base64::engine::general_purpose::STANDARD.encode(mp3);
    if let Ok(mut c) = cache.lock() {
        c.push_front((cle, b64.clone()));
        c.truncate(TAILLE_CACHE);
    }
    Ok(b64)
}

/// « Kompagnon.exe --test-voix » : lit une phrase avec Ariane et écrit le résultat à côté de l'exe.
pub fn test_en_ligne_de_commande() {
    let dossier = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())).unwrap_or_default();
    let debut = Instant::now();
    let rapport = match synthetiser("Bonjour ! Je suis Ariane, la voix de Kompagnon. Étape 1 sur 3 : va voir Bob en 4, moins 18.", VOIX_PAR_DEFAUT) {
        Ok(mp3) => {
            let _ = std::fs::write(dossier.join("test-voix.mp3"), &mp3);
            format!("OK : {} octets de son en {} ms", mp3.len(), debut.elapsed().as_millis())
        }
        Err(e) => format!("ECHEC : {e}"),
    };
    let detail = JOURNAL.lock().map(|j| j.join("\r\n")).unwrap_or_default();
    let rapport = format!("{rapport}\r\n\r\nDétail :\r\n{detail}\r\n");
    let _ = std::fs::write(dossier.join("test-voix.txt"), rapport);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jeton_identique_a_edge_tts() {
        // Valeurs calculées avec edge-tts 7.x (Python) pour les mêmes instants.
        assert_eq!(
            voix_drm::generate_sec_ms_gec_v2(134_103_735_000_000_000),
            "C7C6AB17E4EF2C2E-1A6BF56C7C9716A05594614506177B78F302373F4C536ADB231860AB3D50D3F1"
        );
        assert_eq!(
            voix_drm::generate_sec_ms_gec_v2(134_444_736_000_000_000),
            "99E54519B490BE5C-E162DB0977FBDCB9B86DD8148BF1BCDC3C0303176CE39852A42B415935C20654"
        );
    }

    #[test]
    fn noms_de_voix() {
        assert_eq!(nom_complet("fr-CH-ArianeNeural").unwrap(), "Microsoft Server Speech Text to Speech Voice (fr-CH, ArianeNeural)");
        assert_eq!(nom_complet("fr-FR-VivienneMultilingualNeural").unwrap(), "Microsoft Server Speech Text to Speech Voice (fr-FR, VivienneMultilingualNeural)");
        assert!(nom_complet("Microsoft Hortense").is_none());
        assert!(nom_complet("fr-FR-<x>Neural").is_none());
    }

    #[test]
    fn echappement() {
        assert_eq!(texte_ssml("Tofu & Bouftou <3 \u{b}"), "Tofu &amp; Bouftou &lt;3  ");
    }

    #[test]
    fn morceau_audio() {
        let entete = b"Path:audio\r\nContent-Type:audio/mpeg";
        let mut b = (entete.len() as u16).to_be_bytes().to_vec();
        b.extend_from_slice(entete);
        b.extend_from_slice(&[1, 2, 3]);
        assert_eq!(extraire_audio(&b), &[1, 2, 3]);
    }
}
