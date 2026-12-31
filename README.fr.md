**Français** · [Read in English](README.md) · [**Télécharger le ZIP Windows**](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) · [Nouveautés](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest)

# Tizécaille · Organisateur multicompte pour Dofus 3

## Ton Crâ joue en premier. Ton Éni reste chef. La fenêtre suit le combat.

Tu lances le combat avec ton Éni, mais ton Crâ a la plus grosse initiative. **Dès que Dofus signale le tour du Crâ, sa fenêtre passe au premier plan.** Pas besoin d’Alt+Tab, de raccourci ou de clic sur la barre.

**Tizécaille change de fenêtre. Tu joues chaque tour.** Aucun clic ni aucune frappe ne sont envoyés à Dofus.

![Barre flottante avec le personnage actif et le chef](docs/preview/078/bar-fr.png)

### Ta team joue, Tizécaille apprend son ordre

Imaginons une équipe de quatre. Tes personnages jouent dans cet ordre, même si des monstres s’intercalent entre leurs tours.

**Crâ → Panda → Iop → Éni → Crâ**

- **Dès le premier signal**, Tizécaille affiche la fenêtre du personnage attendu. Tu peux laisser les valeurs d’initiative vides.
- **Quand le tour revient au Crâ**, Tizécaille a observé un cycle complet. Il mémorise cet ordre sur ton PC et le retrouve au prochain lancement.
- **Pour ranger ta barre**, active le classement automatique dans **Équipe → Combat**. Le premier perso de ta liste garde sa place. Si c’est l’Éni, tu verras **Éni → Crâ → Panda → Iop**. La couronne indique le chef et le point vert indique la fenêtre active.
- **Après le combat**, tu peux revenir automatiquement sur ton Éni, même si le Iop a porté le dernier coup. Cette option expérimentale, désactivée par défaut, reconnaît localement le texte de l’écran de résultats.

### Deux façons de changer de perso dans la même application

| Mode | Ce que tu fais |
| --- | --- |
| **Automatique** | Active les notifications de début de tour sur chaque compte Dofus et le changement automatique de fenêtre dans Tizécaille. Garde une fenêtre de ta team au premier plan. |
| **Manuel** | Attribue une touche à chaque perso, passe au suivant ou au précédent, ou clique sur la barre. Tes raccourcis restent disponibles en mode automatique. |

[**Télécharger pour Windows**](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) · Gratuit et open source · Français et anglais · Projet de fans indépendant

## Entre deux combats

Retrouve ta team, ta checklist du jour et tes minuteurs sur l’accueil. Sur la barre flottante, le point vert indique la fenêtre active et la couronne repère ton chef. Fais glisser l’œuf pour déplacer la barre.

![Accueil avec équipe, raccourcis et checklist du jour](docs/preview/078/start-fr.png)

## Avant de lancer le donjon

Cherche **Bouftou Royal**, consulte les résistances du boss et ouvre les quêtes liées. Vérifie qui en est à quelle étape avant de réunir tout le monde. Dans **Quêtes → Suivi**, clique sur les coordonnées pour centrer la carte sans fermer le guide.

![Galerie des donjons avec portraits de boss et filtres](docs/preview/078/hero-fr.png)

## Est-ce que cette ceinture vaut le coup ?

Dans **Outils → Comparateur**, copie A vers B et change une pièce. Ici, ajouter la ceinture à l’amulette du Strigide donne **+110 en puissance** avec le bonus de panoplie, mais coûte **16 en résistance critique** à jets maximums. Active **Écarts seuls** pour isoler les changements.

<details>
<summary>Voir les stats et résistances côte à côte</summary>

![Comparaison de deux équipements du Strigide](docs/preview/078/gear-fr.png)

</details>

## Une liste de courses pour toute l’équipe

Prépare sept jours d’Almanax pour huit personnages maximum. Ajoute les offrandes, les clés et les ingrédients au **Panier**. Il regroupe les doublons et déduit le stock que tu as saisi. Les prix sont manuels.

_Captures de la 0.79.0 avec des personnages de démonstration. Visuels du jeu © Ankama via [DofusDB](https://dofusdb.fr) et [DofusDu.de](https://dofusdu.de). Le comparateur utilise les jets théoriques hors forgemagie, conditions et effets actifs._

## Installer sur Windows

1. [Télécharge Tizecaille.zip](https://github.com/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest/download/Tizecaille.zip) et extrais tout dans un dossier dédié.
2. Lance **Tizécaille.exe** en conservant WebView2Loader.dll à côté.
3. Connecte tes personnages, choisis ton chef dans **Équipe** et vérifie tes raccourcis dans **Réglages → Commandes**.

Choisis **Français** ou **English** au premier lancement. Tu peux changer de langue dans **Réglages → Affichage**. Certains textes et les données de jeu restent en français.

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
- **Almanax** sur sept jours (via [api.dofusdu.de](https://api.dofusdu.de)).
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
