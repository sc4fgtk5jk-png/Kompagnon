[English](README.md) · **Français** · [**Télécharger Tizécaille pour Windows**](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) · [Notes de version](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest)

![Tizécaille et sa barre flottante](docs/preview/tizecaille-fr.png)

# Organisateur multi-comptes et overlay pour Dofus 3

Dans le HUD **Escouade**, tes personnages gardent leur place quand tu changes de fenêtre. Le point vert indique le personnage actif, la couronne indique le chef choisi. Déplace la barre par l’œuf ou passe en mode réduit.

## Comment battre le Bouftou Royal ?

Tape cette question dans **Rechercher**. L’Éclaireur retrouve les fiches par mots-clés, même hors ligne. Explore 144 donjons, 106 stratégies et 1 998 quêtes. Clique sur une quête liée pour consulter le suivi que tu as enregistré par personnage.

![Éclaireur](docs/preview/eclaireur.png)

## Prêt pour le donjon ?

Ouvre la fiche du boss, vérifie ses résistances et prépare ta stratégie. Dans **Quêtes liées**, vérifie qui a encore une étape à valider avant de lancer le combat.

![Galerie des donjons](docs/preview/donjons.png)

## Reprends la bonne quête sur le bon perso

Regroupe les étapes proches et retrouve les prérequis que tu dois encore vérifier. La progression que tu coches reste associée à chaque personnage.

![Parcours de quêtes](docs/preview/route.png)

## Garde la carte sous les yeux

Clique sur **+ Carte** dans Quêtes, Donjons ou Outils. Dans **Quêtes → Suivi**, sélectionne un personnage puis clique sur les coordonnées pour repérer son objectif. **Actualiser** relit la progression enregistrée.

## Que gagnes-tu en changeant de panoplie ?

Dans **Outils → Comparateur**, cherche tes objets en français, copie A vers B et remplace une pièce. Les écarts **B − A** incluent les bonus de panoplie et les malus. Jets théoriques hors forgemagie, conditions et effets actifs. Données de [DofusDu.de](https://dofusdu.de).

## Prépare les courses de toute l’équipe

Dans **Almanax → 7 jours**, coche les jours utiles et choisis de 1 à 8 personnages. Ajoute les offrandes au **Panier**, avec tes clés, butins et ingrédients. Tizécaille regroupe les quantités et déduit une seule fois le stock de ton profil métier. Les prix sont saisis manuellement.

## Que fabriquer avec tes ressources ?

Dans **Outils → Atelier des métiers**, choisis ton métier et recherche une ressource. Ouvre une recette pour voir ce qui manque à ton lot selon le stock que tu as renseigné.

![Recettes associées au blé](docs/preview/atlas.png)

**Entre deux combats**, compare tes gains nets par heure dans le bilan, chronomètre tes runs dans le carnet de PL ou change les couleurs de ton HUD.

![Palettes et densité](docs/preview/palettes.png)

_Captures avec données de démonstration. Les portraits en jeu proviennent de DofusDB, © Ankama._

## Installer sur Windows

1. [Télécharge Tizecaille.zip](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) et extrais tout dans un dossier dédié.
2. Lance **Tizécaille.exe** en conservant WebView2Loader.dll à côté.
3. Connecte tes personnages, choisis ton chef dans **Équipe** et vérifie tes raccourcis dans **Réglages → Commandes**.

Choisis **Français** ou **English** au premier lancement. Tu peux changer de langue dans **Réglages → Affichage**. Certains textes et les données de jeu restent en français.

![Langue](docs/preview/langue.png)

Déjà installé ? Depuis la 0.73.0 ou une version plus ancienne, extrais cette version dans un nouveau dossier et change ton raccourci une fois. Le profil reste au même endroit.

> Tizécaille est un projet de fan, non officiel. Il n'est ni affilié ni approuvé par Ankama.
> Dofus est une marque d'Ankama Games.

## Comment fonctionne la barre ?

- **aucune lecture** de la mémoire ou du trafic réseau du jeu ;
- **aucun clic ni aucune frappe** envoyés au jeu : Tizécaille choisit seulement quelle fenêtre
  passe au premier plan ;
- les commandes `/travel` sont **copiées dans le presse-papier** : c'est le joueur qui les colle
  et valide lui-même ;
- l'ordre du combat est appris en observant le clignotement des fenêtres dans la barre des
  tâches de Windows. Le retour facultatif au chef utilise aussi une reconnaissance locale de l’écran de fin de combat. Cette option expérimentale est désactivée par défaut.

## Interface Œuf infernal

Depuis **Accueil**, consulte l’équipe connectée, la checklist et les minuteurs. La couronne indique le chef choisi dans Tizécaille. Les six raccourcis Ctrl+1 à Ctrl+6 restent disponibles dans l’ordre Carte, Quêtes, Donjons, Équipe, Outils et Réglages.

[Dernières notes de version](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest)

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
`Tizécaille.exe` et à livrer avec `WebView2Loader.dll`.

### Mises à jour

Au démarrage, Tizécaille recherche les versions stables sur [GitHub](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases). Les préversions sont exclues du canal stable.

Plus de détails (architecture, tests, mode sans le jeu) : [LISEZ-MOI.md](LISEZ-MOI.md).

## Contribuer

Les suggestions et corrections sont les bienvenues via les issues et les pull requests.
Deux règles pour le contenu du jeu : chaque position ajoutée est vérifiée sur au moins deux
sources, et on écrit ses propres explications plutôt que de recopier les guides existants.

## Licence

[MIT](LICENSE)
