# Kompagnon

**Compagnon overlay multi-comptes pour Dofus 3**, pour Windows.

Kompagnon aide à jouer plusieurs personnages en même temps : on passe d'une fenêtre à l'autre
en une touche, une petite barre au-dessus du jeu montre la team dans l'ordre du combat, et un
guide de quêtes, l'almanax et un assistant de chasse au trésor sont à portée de main.

> Kompagnon est un projet de fan, non officiel. Il n'est ni affilié ni approuvé par Ankama.
> Dofus est une marque d'Ankama Games.

## Un outil qui respecte les règles du jeu

Kompagnon fonctionne comme un Alt+Tab amélioré. Il est conçu pour rester du bon côté des
conditions d'utilisation de Dofus :

- **aucune lecture** de la mémoire ou du trafic réseau du jeu ;
- **aucun clic ni aucune frappe** envoyés au jeu : Kompagnon choisit seulement quelle fenêtre
  passe au premier plan ;
- les commandes `/travel` sont **copiées dans le presse-papier** : c'est le joueur qui les colle
  et valide lui-même ;
- l'ordre du combat est appris en observant le clignotement des fenêtres dans la barre des
  tâches de Windows, rien de plus.

## Fonctionnalités

- **Changement de fenêtre** : F1 / F2 (ou les touches de son choix) pour passer au personnage
  suivant ou précédent, et une touche par personnage.
- **Barre de team** au-dessus du jeu, qui suit l'ordre de jeu appris pendant les combats.
- **Guide de quêtes** : recherche, étapes, positions vérifiées, prérequis, parcours ; la
  commande `/travel` est prête à coller.
- **Guides des Dofus** et suivi de l'Archidex.
- **Almanax** du jour (via [api.dofusdu.de](https://api.dofusdu.de)).
- **Assistant de chasse au trésor** (via l'API publique de [DofusDB](https://dofusdb.fr)).
- **Carnet PL** pour suivre ses sessions de montée en niveau.
- **Mémoire de la place** de chaque fenêtre, icône près de l'horloge, mises à jour signalées
  par un bandeau (rien ne s'installe tout seul).

## Installer

Télécharger le zip de la dernière version dans les
[Releases](https://github.com/sc4fgtk5jk-png/Kompagnon/releases), le dézipper, puis lancer `Kompagnon.exe`
(garder `WebView2Loader.dll` dans le même dossier). Le fichier `A LIRE.txt` du zip explique
les premiers pas. WebView2 est déjà présent sur Windows 10 et 11 à jour.

## Politique de signature du code

Les versions Windows sont signées gratuitement grâce à [SignPath.io](https://about.signpath.io/),
avec un certificat de la [SignPath Foundation](https://signpath.org/). Rôles de l'équipe, ce qui
est signé et vie privée : [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md).

Free code signing provided by SignPath.io, certificate by SignPath Foundation
([code signing policy](CODE_SIGNING_POLICY.md)).

## Compiler

Kompagnon est fait avec [Tauri 2](https://tauri.app) : un cœur en Rust (`src-tauri/`) et une
interface en HTML/JS (`ui/`) embarquée dans l'exe.

### Sous Windows

Installer Rust, les Build Tools C++ de Visual Studio et `tauri-cli`
(`cargo install tauri-cli --version "^2"`), puis dans `src-tauri/` :

```
cargo tauri build
```

### Depuis Linux (cross-compilation)

```
rustup target add x86_64-pc-windows-gnu
sudo apt install gcc-mingw-w64-x86-64

cd src-tauri
CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc \
cargo build --release --target x86_64-pc-windows-gnu --features tauri/custom-protocol
```

L'exe sort dans `target/x86_64-pc-windows-gnu/release/organiseur-dofus.exe`, à renommer
`Kompagnon.exe` et à livrer avec `WebView2Loader.dll`.

### Mises à jour (facultatif)

Pour que l'appli vérifie les nouvelles versions, donner l'adresse de son propre serveur au
moment de compiler : `KOMPAGNON_MAJ_URL="https://…" cargo build …`. Cette adresse doit
renvoyer un JSON `{ "version": "0.34", "url": "https://…", "notes": "…" }`.
Sans cette variable, Kompagnon ne fait aucune vérification.

Plus de détails (architecture, tests, mode sans le jeu) : [LISEZ-MOI.md](LISEZ-MOI.md).

## Contribuer

Les suggestions et corrections sont les bienvenues via les issues et les pull requests.
Deux règles pour le contenu du jeu : chaque position ajoutée est vérifiée sur au moins deux
sources, et on écrit ses propres explications plutôt que de recopier les guides existants.

## Licence

[MIT](LICENSE)
