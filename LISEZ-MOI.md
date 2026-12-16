# Kompagnon — sources (v0.33)

Kompagnon (ex « Organiseur Dofus ») est une appli Windows pour jouer en multi-comptes à Dofus :
changer de fenêtre en une touche, barre de la team au-dessus du jeu, guide de quêtes, almanax,
guides des Dofus, assistant de chasse au trésor, carnet PL. Elle est faite avec Tauri 2 :
un cœur en Rust (`src-tauri/`) et une interface en HTML/JS (`ui/`), embarquée dans l'exe.

## Règles absolues

- Jamais de lecture de la mémoire ou du réseau du jeu.
- Jamais de clic ni de frappe envoyés au jeu : Kompagnon choisit seulement quelle fenêtre passe
  devant (comme Alt+Tab). La commande /travel est copiée dans le presse-papier, c'est le joueur
  qui la colle et fait Entrée.
- Ne pas copier le contenu des guides (DPLN, Tougli, Ganymède…) : écrire nos propres explications.
  Les faits (positions, données de quêtes) sont permis.
- Chaque position de jeu ajoutée à la main est vérifiée sur au moins 2 sources.
- L'identifiant `fr.organiseurdofus.app` ne change pas (sinon les réglages des joueurs sont perdus).

## Arborescence

| Fichier | Rôle |
| --- | --- |
| `ui/index.html`, `app.js`, `raccourcis.js`, `style.css` | Fenêtre principale (team, touches, almanax, « Quoi de neuf », mises à jour) |
| `ui/barre.html` | Barre de la team, au-dessus du jeu |
| `ui/guide.html` | Guide de quêtes (quêtes, parcours, par zone, Dofus, Archidex) |
| `ui/pl.html` | Carnet PL (onglet Suivi quand on est le client) |
| `ui/chasse.html` | Assistant de chasse au trésor |
| `src-tauri/src/main.rs` | Démarrage, raccourcis globaux, team, fenêtres flottantes, icône près de l'horloge, commandes de l'interface |
| `src-tauri/src/config.rs` | Réglages (`config.json`), fichiers JSON écrits sans risque, journal |
| `src-tauri/src/fenetres.rs` | Tout ce qui touche à Windows : fenêtres de jeu, premier plan, presse-papier, liens, écoute des clignotements et des changements de fenêtre, instance unique |
| `src-tauri/src/combat.rs` | Apprentissage de l'ordre de jeu grâce aux clignotements des fenêtres |
| `src-tauri/src/placement.rs` | Mémoire de la place et de la taille des fenêtres (`fenetres.json`) |
| `src-tauri/src/dofusdb.rs` | Accès à l'API DofusDB et caches |
| `src-tauri/src/guide.rs` | Guide de quêtes : recherche, étapes, objectifs, positions, prérequis, parcours, contrôle des positions |
| `src-tauri/src/positions_connues.json` | Positions vérifiées à la main (embarquées) |
| `src-tauri/src/dofus.rs`, `dofus_connus.json` | Guides des Dofus et Archidex |
| `src-tauri/src/almanax.rs` | Almanax (api.dofusdu.de) |
| `src-tauri/src/chasse.rs` | Chasse au trésor (DofusDB `/treasure-hunt` et `/point-of-interest`, plus « Mes indices ») |
| `src-tauri/src/voix.rs`, `voix_drm.rs` | Voix naturelles de la narration : service de lecture à voix haute d'Edge (WebSocket, MP3), jeton Sec-MS-GEC repris de msedge-tts (MIT) |
| `src-tauri/src/maj.rs` | Vérification des mises à jour |
| `livraison/Kompagnon/` | Ce qui part dans le zip : `A LIRE.txt`, logos (`WebView2Loader.dll` est produite par la compilation) |
| `outils/recuperation-exe/` | Scripts qui ont permis de récupérer l'interface depuis l'exe v0.33 |

## Données du joueur

Dans `%APPDATA%\fr.organiseurdofus.app\` : `config.json`, `progression.json` (guide),
`positions.json` (positions notées par la team), `pl.json`, `chasse.json`, `indices_chasse.json`
(« Mes indices »), `indices_jeu.json`, `archimonstres.json` (caches), `fenetres.json`,
`journal.txt`. Un fichier abîmé est mis de côté en `nom.abime` avant d'être remplacé.

## Compiler l'exe Windows depuis Linux (méthode des livraisons)

Une seule fois :

```
rustup target add x86_64-pc-windows-gnu
sudo apt install gcc-mingw-w64-x86-64
```

Puis, dans `src-tauri/` :

```
CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc \
CARGO_TARGET_DIR=../build-win \
cargo build --release --target x86_64-pc-windows-gnu --features tauri/custom-protocol
```

L'exe sort dans `../build-win/x86_64-pc-windows-gnu/release/organiseur-dofus.exe` :
le renommer `Kompagnon.exe` et le livrer avec `WebView2Loader.dll` (même dossier).
Toute modification de `ui/` demande de recompiler (l'interface est dans l'exe).

Sous Windows, `cargo tauri build` marche aussi (Build Tools C++, Rust et tauri-cli installés).

## Tester

- `cargo test` dans `src-tauri/` (sous Linux : paquets webkit2gtk-4.1, gtk3, libsoup3,
  appindicator, librsvg).
- Mode test sans le jeu : `ORGANISEUR_FENETRES_TEST="Cra,Eni,Enu"` fait apparaître de fausses
  fenêtres Dofus. `ORGANISEUR_API` et `ORGANISEUR_ALMANAX` remplacent les adresses de DofusDB et
  de l'almanax (utile pour un faux serveur).
- Interface : Playwright avec un faux `window.__TAURI__`.

## Mises à jour automatiques

Au démarrage puis toutes les 6 heures, Kompagnon demande à GitHub la dernière release publiée :
`https://api.github.com/repos/sc4fgtk5jk-png/Kompagnon/releases/latest` (API publique, sans jeton).
Si son `tag_name` (ex. `v0.35.0`) est plus récent que la version de l'appli, un bandeau l'annonce
(le texte de la release sert de notes). Le zip retenu est celui joint à la release dont le nom
contient « Windows » (sinon le premier zip, sinon la page de la release).

Si le zip est joint à la release (`https://github.com/…/releases/download/…`), le bandeau propose
« Installer maintenant » (code : `src-tauri/src/installation.rs`). Rien ne s'installe sans la
confirmation « Oui, installer ». Ensuite :

1. le zip est téléchargé dans `.kompagnon-maj\` à côté de l'exe (événement `maj-progression`
   `{ etape, recu, total }` pour la barre de progression) ;
2. il est décompressé ; il doit contenir `Kompagnon.exe` (commençant par `MZ`), à la racine ou
   dans un dossier. Les `.json` du zip ne sont jamais installés ;
3. chaque fichier en place est renommé `nom.ancien-kompagnon` (Windows accepte de renommer un
   exe ou une dll en cours d'utilisation), puis le nouveau est copié. Le `Kompagnon.exe` du zip
   remplace l'exe lancé même s'il a été renommé. Au moindre échec, tout est remis comme avant ;
4. le nouvel exe est lancé avec `--apres-maj` (il attend que l'ancien soit fermé, au plus 20 s)
   et l'ancien se ferme. Au démarrage, les `.ancien-kompagnon` et `.kompagnon-maj\` sont supprimés,
   puis « Quoi de neuf » s'ouvre.

Les réglages et données sont dans le dossier de configuration (AppData), pas à côté de l'exe :
la mise à jour n'y touche pas. Sans zip joint, le bandeau propose seulement « Télécharger ».

Pour publier une mise à jour : créer une release avec un tag `v0.xx.0`, y joindre
`Kompagnon-0.xx.0-Windows.zip`, et la **publier** (un brouillon ou une pré-version n'est pas vu).

Une autre adresse peut être mise dans `config.json` (champ `maj_url`) ; elle peut renvoyer une
release GitHub ou l'ancien format `{ "version": "0.34", "url": "https://…", "notes": "…" }`.
Les anciennes adresses Google Apps Script sont remplacées automatiquement par l'adresse GitHub.

## Changer de version

Mettre le même numéro dans `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`,
`ui/index.html` (v0.xx affiché) et `ui/app.js` (`QUOI_DE_NEUF`), puis mettre à jour
`livraison/Kompagnon/A LIRE.txt`. Livraison : `Kompagnon-0.xx-Windows.zip` contenant
`Kompagnon.exe`, `WebView2Loader.dll` et `A LIRE.txt`.

## Historique

Les sources de la v0.33 avaient été perdues avec un ancien environnement de travail.
Le 16/12/2026, l'interface exacte a été récupérée depuis `Kompagnon.exe` v0.33, puis le cœur
Rust a été réécrit à partir de cette interface et des textes de l'exe. Différence voulue :
la chasse au trésor utilise maintenant la vraie base de chasse de DofusDB (carte exacte dans
la direction donnée) au lieu des points de la carte du monde.
