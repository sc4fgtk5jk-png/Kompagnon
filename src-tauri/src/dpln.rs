//! Indices de dialogue. Correspondance exacte et unique, aucun texte de guide renvoyé.
//! On traduit uniquement une intention identifiable en conseil original.
use crate::Etat;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::State;

const HOTE: &str = "https://www.dofuspourlesnoobs.com/";
const MAX_REPLIQUES: usize = 6;

fn cache() -> &'static Mutex<HashMap<String, Vec<String>>> {
    static C: OnceLock<Mutex<HashMap<String, Vec<String>>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Minuscules sans accents, ponctuation remplacée par des espaces.
pub fn normaliser(t: &str) -> String {
    let mut s = String::with_capacity(t.len());
    for c in t.chars().flat_map(|c| c.to_lowercase()) {
        let r = match c {
            'à' | 'â' | 'ä' | 'á' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' | 'í' => 'i',
            'ô' | 'ö' | 'ó' => 'o',
            'û' | 'ù' | 'ü' | 'ú' => 'u',
            'ç' => 'c',
            'œ' => {
                s.push_str("oe");
                continue;
            }
            c if c.is_alphanumeric() => c,
            _ => ' ',
        };
        s.push(r);
    }
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn entite(nom: &str) -> Option<String> {
    if let Some(n) = nom.strip_prefix('#') {
        let v = if let Some(h) = n.strip_prefix('x').or_else(|| n.strip_prefix('X')) {
            u32::from_str_radix(h, 16).ok()
        } else {
            n.parse::<u32>().ok()
        };
        return v.and_then(char::from_u32).map(|c| c.to_string());
    }
    let c = match nom {
        "nbsp" => " ", "amp" => "&", "lt" => "<", "gt" => ">", "quot" => "\"", "apos" | "rsquo" | "lsquo" => "'",
        "laquo" => "«", "raquo" => "»", "ldquo" => "“", "rdquo" => "”", "hellip" => "…", "ndash" | "mdash" => "-",
        "agrave" => "à", "acirc" => "â", "auml" => "ä", "eacute" => "é", "egrave" => "è", "ecirc" => "ê", "euml" => "ë",
        "icirc" => "î", "iuml" => "ï", "ocirc" => "ô", "ouml" => "ö", "ugrave" => "ù", "ucirc" => "û", "uuml" => "ü",
        "ccedil" => "ç", "oelig" => "œ", "Eacute" => "É", "Agrave" => "À", "Ccedil" => "Ç",
        _ => return None,
    };
    Some(c.to_string())
}

fn decoder(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    let mut reste = t;
    while let Some(i) = reste.find('&') {
        out.push_str(&reste[..i]);
        let apres = &reste[i + 1..];
        match apres.find(';').filter(|j| *j <= 10) {
            Some(j) => match entite(&apres[..j]) {
                Some(c) => {
                    out.push_str(&c);
                    reste = &apres[j + 1..];
                }
                None => {
                    out.push('&');
                    reste = apres;
                }
            },
            None => {
                out.push('&');
                reste = apres;
            }
        }
    }
    out.push_str(reste);
    out
}

/// Découpe la page en blocs de texte (paragraphes, lignes de liste, retours à la ligne).
pub fn blocs(html: &str) -> Vec<String> {
    let mut h = html.to_string();
    for balise in ["script", "style", "noscript"] {
        loop {
            let bas = h.to_lowercase();
            let Some(a) = bas.find(&format!("<{balise}")) else { break };
            let fin = format!("</{balise}>");
            let b = bas[a..].find(&fin).map(|x| a + x + fin.len()).unwrap_or(h.len());
            h.replace_range(a..b, " ");
        }
    }
    let mut texte = String::with_capacity(h.len());
    let mut dans = false;
    let mut balise = String::new();
    for c in h.chars() {
        if dans {
            if c == '>' {
                dans = false;
                let b = balise.to_lowercase();
                let nom = b.trim_start_matches('/').split(|x: char| x.is_whitespace() || x == '/').next().unwrap_or("");
                if matches!(nom, "p" | "br" | "li" | "div" | "h1" | "h2" | "h3" | "h4" | "tr" | "td") {
                    texte.push('\n');
                }
                balise.clear();
            } else {
                balise.push(c);
            }
        } else if c == '<' {
            dans = true;
        } else {
            texte.push(c);
        }
    }
    decoder(&texte)
        .split('\n')
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect()
}

/// Répliques entre guillemets français d'un bloc.
pub fn citations(bloc: &str) -> Vec<String> {
    let mut v = Vec::new();
    let mut reste = bloc;
    while let Some(a) = reste.find('«') {
        let apres = &reste[a + '«'.len_utf8()..];
        let Some(b) = apres.find('»') else { break };
        let c = apres[..b].trim().trim_matches(|x: char| x == '"' || x == ' ').to_string();
        if c.chars().count() >= 3 && c.chars().count() <= 220 {
            v.push(c);
        }
        reste = &apres[b + '»'.len_utf8()..];
    }
    v
}

/// Mots du nom du PNJ qui servent à le reconnaître (« Ganymède », « Maître Fanlagoul »…).
pub fn repliques(html: &str, pnj: &str) -> Vec<String> {
    let nom=normaliser(pnj);
    if nom.len()<3 || matches!(nom.as_str(),"chef"|"garde"|"maitre"|"capitaine"|"personnage") {return vec![];}
    let blocs=blocs(html);
    let mut rencontres=blocs.iter().enumerate().filter(|(_,b)| {
        let n=normaliser(b.split('«').next().unwrap_or(""));
        ["aller voir ","retourner voir ","parler a ","discuter avec ","retrouver "].iter().any(|prefixe|
            n.strip_prefix(prefixe).is_some_and(|suite| suite==nom ||
                suite.strip_prefix(&nom).is_some_and(|r|r.starts_with(" en ")||r.starts_with(" et "))))
    });
    let Some((i,b))=rencontres.next() else{return vec![]};
    if rencontres.next().is_some(){return vec![];}
    let mut candidats=citations(b);
    if candidats.is_empty() {
        if let Some(s)=blocs.get(i+1) {
            let n=normaliser(s.split('«').next().unwrap_or(""));
            if matches!(n.as_str(),"lui dire"|"lui repondre"|"repondre"|"choisir"){
                candidats=citations(s);
            }
        }
    }
    let mut indices=vec![];
    for c in candidats.into_iter().take(MAX_REPLIQUES) {
        let t=normaliser(&c);
        let indice=match t.as_str() {
            "oui"|"accepter"|"c est d accord"|"d accord" => "Choisis la réponse qui marque ton accord.",
            "non"|"refuser"|"non merci" => "Décline la proposition.",
            "je reviendrai" => "Indique que tu reviendras.",
            _ if t.starts_with("je cherche ") || t.starts_with("demander ou ") => "Demande des renseignements sur ce que tu recherches.",
            _ if t.starts_with("proposer son aide") => "Offre ton aide.",
            _ => return vec![],
        };
        indices.push(indice.to_string());
    }
    indices
}

#[tauri::command]
pub async fn reponses_dialogue(etat: State<'_, Etat>, urls: Vec<String>, pnj: String) -> Result<Vec<String>, String> {
    for url in urls.iter().filter(|u| u.starts_with(HOTE)).take(3) {
        // Ne conserver que nos indices, jamais le contenu de la page.
        let cle=format!("{}|{}",url,normaliser(&pnj));
        if let Some(indices)=cache().lock().unwrap().get(&cle).cloned(){return Ok(indices);}
        let Ok(reponse)=etat.http.get(url).send().await else {continue};
        if !reponse.status().is_success() || !reponse.url().as_str().starts_with(HOTE) {continue;}
        if let Ok(octets) = crate::donnees::lire_borne(reponse, 8 * 1024 * 1024).await {
            let page = String::from_utf8_lossy(&octets);
            let indices = repliques(&page, &pnj);
            let mut memo = cache().lock().unwrap();
            if memo.len() >= 512 {
                if let Some(ancienne) = memo.keys().next().cloned() { memo.remove(&ancienne); }
            }
            memo.insert(cle, indices.clone());
            return Ok(indices);
        }
    }
    Ok(vec![])
}

#[cfg(test)]
mod tests_dpln {
    use super::*;

    const PAGE: &str = r#"<html><head><script>var x = "« pas ça »";</script></head><body>
    <h2>Étape 1</h2>
    <p>Aller voir <strong>Ganymède</strong> en [-2,0].</p>
    <p>Lui dire &laquo;&nbsp;Je cherche les six Dofus&nbsp;&raquo; puis « C'est d'accord ».</p>
    <p>Aller voir Maître Corbac.</p><p>Répondre « Non merci ».</p>
    <li>Parler à Ganym&egrave;de et choisir « Je reviendrai ».</li>
    </body></html>"#;

    #[test]
    fn repliques_du_pnj_seulement() {
        let r = repliques(PAGE, "Ganymède");
        assert!(r.is_empty()); // deux rencontres ambiguës
        assert_eq!(repliques(PAGE, "Maître Corbac"), vec!["Décline la proposition."]);
        assert!(repliques(PAGE, "Corbac").is_empty());
        assert!(repliques(PAGE, "Inconnu").is_empty());
        assert!(repliques(PAGE, "").is_empty());
    }

    #[test]
    fn scripts_ignores_et_entites() {
        assert!(!blocs(PAGE).iter().any(|b| b.contains("pas ça")));
        assert!(blocs(PAGE).iter().any(|b| b.contains("Ganymède")));
        assert_eq!(normaliser("Maître Œuf, l'Éternel"), "maitre oeuf l eternel");
    }
}
