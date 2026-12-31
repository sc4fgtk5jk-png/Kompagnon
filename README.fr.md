<img src="ui/oeuf.png" width="92" alt="Œuf infernal">

# Tizécaille

Anciennement **Kompagnon**. Lance toujours `Kompagnon.exe` sous Windows.

[English](README.md) · **Français** · [Télécharger pour Windows](https://github.com/sc4fgtk5jk-png/Kompagnon/releases/latest)

**Organisateur multi-comptes et overlay en jeu pour Dofus 3 sur Windows**

À qui de jouer ? Quel personnage doit encore valider cette quête ? Kompagnon affiche l’ordre de jeu au-dessus de Dofus et garde le fil des quêtes de chaque personnage.

| Outil | Ce que tu peux faire |
| --- | --- |
| **Barre flottante** | Passe d’un personnage à l’autre en une touche et repère ton chef grâce à la couronne. |
| **Parcours de quêtes** | Regroupe les étapes proches et retrouve les prérequis manquants de chaque personnage. |
| **Fiches de donjons** | Consulte les résistances du boss et note ta stratégie, les rôles et l’ordre des salles. |
| **Chasse au trésor** | Recherche un indice et copie la destination à coller en jeu. |
| **Carnet PL** | Chronomètre tes runs et compare ton record à la moyenne du groupe. |

 ![Galerie de donjons · données de démonstration](docs/preview/donjons.png)

Ouvre **Quêtes liées** dans une fiche de donjon pour consulter le suivi de chaque personnage. Les portraits © Ankama sont chargés depuis DofusDB à l’affichage.

**Quêtes → Succès** · Recherche parmi 2 857 fiches, suis tes succès par personnage et consulte les quêtes et donjons associés.

<details>
<summary>Voir le parcours de quêtes avec un personnage fictif</summary>

![Étapes proches et accès à vérifier](docs/preview/route.png)

</details>

> Kompagnon est un projet de fan, non officiel. Il n'est ni affilié ni approuvé par Ankama.
> Dofus est une marque d'Ankama Games.

## Un outil qui respecte les règles du jeu

Tizécaille fonctionne comme un Alt+Tab amélioré. Il est conçu pour rester du bon côté des
conditions d'utilisation de Dofus :

- **aucune lecture** de la mémoire ou du trafic réseau du jeu ;
- **aucun clic ni aucune frappe** envoyés au jeu : Kompagnon choisit seulement quelle fenêtre
  passe au premier plan ;
- les commandes `/travel` sont **copiées dans le presse-papier** : c'est le joueur qui les colle
  et valide lui-même ;
- l'ordre du combat est appris en observant le clignotement des fenêtres dans la barre des
  tâches de Windows. Le retour facultatif au chef utilise aussi une reconnaissance locale de l’écran de fin de combat. Cette option expérimentale est désactivée par défaut.

## Interface Œuf infernal

Depuis **Accueil**, consulte l’équipe connectée, la checklist et les minuteurs. La couronne indique le chef choisi dans Kompagnon. Les six raccourcis Ctrl+1 à Ctrl+6 restent disponibles dans l’ordre Carte, Quêtes, Donjons, Équipe, Outils et Réglages.

[Dernières notes de version](https://github.com/sc4fgtk5jk-png/Kompagnon/releases/latest)

## Parcours de quêtes

Dans **Quêtes → Parcours de quêtes**, indique le niveau du personnage (200 pour un Oméga). Le parcours reprend à la première étape inachevée. Dans **Accès à vérifier**, confirme uniquement les quêtes déjà acceptées en jeu. Tu peux annuler cette confirmation à tout moment. Elle ne valide aucun prérequis.

## Fonctionnalités

- **Changement de fenêtre** : F1 / F2 (ou les touches de son choix) pour passer au personnage
  suivant ou précédent, et une touche par personnage.
- **Barre de team** au-dessus du jeu, qui suit l'ordre de jeu appris pendant les combats.
- **Cadres de couleur** : un liseré fin de la couleur du perso autour de chaque fenêtre de jeu,
  avec son nom, pour s'y retrouver en grille (transparent aux clics).
- **Guide de quêtes** : recherche, étapes, positions vérifiées, prérequis, parcours ; la
  commande `/travel` est prête à coller.
- **Guides des Dofus** et suivi de l'Archidex.
- **Almanax** du jour (via [api.dofusdu.de](https://api.dofusdu.de)).
- **Assistant de chasse au trésor** (via l'API publique de [DofusDB](https://dofusdb.fr)).
- **Équipe par code** : présence, étapes de quête validées par chacun, rendez-vous et messages
  entre amis, relayés par le service gratuit [ntfy.sh](https://ntfy.sh) (canal tiré du code).
- **Narration des quêtes** avec des voix naturelles de Microsoft (service de lecture à voix
  haute d'Edge ; seul le texte de l'étape est envoyé), voix Windows sans Internet.
- **Carnet PL** pour suivre ses sessions de montée en niveau, avec un chrono de run (record,
  moyenne, progression par groupe).
- **Minuteurs** (enclos, craft, événements…) qui tournent même fenêtres cachées, avec une petite
  alerte au-dessus du jeu qui ne prend pas le clavier.
- **Mémoire de la place** de chaque fenêtre, icône près de l'horloge, mises à jour signalées
  par un bandeau (rien ne s'installe tout seul).

## Installer

Télécharger le zip de la dernière version, le dézipper, puis lancer `Kompagnon.exe`
(garder `WebView2Loader.dll` dans le même dossier). Le fichier `A LIRE.txt` du zip explique
les premiers pas. WebView2 est déjà présent sur Windows 10 et 11 à jour.

## Compiler

Tizécaille est fait avec [Tauri 2](https://tauri.app) : un cœur en Rust (`src-tauri/`) et une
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

### Mises à jour

Au démarrage, Kompagnon recherche les versions stables sur [GitHub](https://github.com/sc4fgtk5jk-png/Kompagnon/releases). Les préversions sont exclues du canal stable.

Plus de détails (architecture, tests, mode sans le jeu) : [LISEZ-MOI.md](LISEZ-MOI.md).

## Contribuer

Les suggestions et corrections sont les bienvenues via les issues et les pull requests.
Deux règles pour le contenu du jeu : chaque position ajoutée est vérifiée sur au moins deux
sources, et on écrit ses propres explications plutôt que de recopier les guides existants.

## Licence

[MIT](LICENSE)
