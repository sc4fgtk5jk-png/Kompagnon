# Politique de signature du code / Code signing policy

*Français ci-dessous — English below.*

## Français

Les versions Windows de Kompagnon sont signées gratuitement grâce à
[SignPath.io](https://about.signpath.io/), avec un certificat fourni par la
[SignPath Foundation](https://signpath.org/).

- **Ce qui est signé** : uniquement `Kompagnon.exe`, compilé à partir du code de ce dépôt par
  GitHub Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml)), sur les
  serveurs de GitHub. `WebView2Loader.dll` est un fichier de Microsoft livré tel quel.
- **Chaque signature est approuvée à la main** par l'approbateur ci-dessous, version par version.
- **Équipe** :
  - Auteurs (committers) : [KetchupSpicy](https://github.com/sc4fgtk5jk-png)
  - Relecteurs (reviewers) : [KetchupSpicy](https://github.com/sc4fgtk5jk-png)
  - Approbateurs (approvers) : [KetchupSpicy](https://github.com/sc4fgtk5jk-png)
- Les contributions extérieures passent par une pull request relue avant d'être fusionnée.

### Vie privée

Kompagnon ne collecte aucune donnée personnelle et n'envoie rien sur le joueur ni sur ses
personnages. Il ne lit ni la mémoire ni le trafic réseau du jeu.

Pour fonctionner, il interroge uniquement des services publics, avec une requête web ordinaire
(comme un navigateur, donc avec l'adresse IP de l'ordinateur) :

- [api.dofusdu.de](https://api.dofusdu.de) : l'almanax du jour demandé ;
- [api.dofusdb.fr](https://api.dofusdb.fr) : les données du jeu (quêtes, Dofus, objets,
  chasse au trésor : la position et la direction tapées par le joueur) ;
- l'adresse de mise à jour, seulement si elle est configurée (champ `maj_url` de
  `config.json`) : elle reçoit une simple demande « quelle est la dernière version ? ».

Les réglages et la progression restent sur l'ordinateur, dans
`%APPDATA%\fr.organiseurdofus.app\`. Désinstaller : quitter Kompagnon, supprimer son dossier,
et ce dossier `%APPDATA%` si on veut effacer les réglages.

## English

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by
[SignPath Foundation](https://signpath.org/).

- **What is signed**: only `Kompagnon.exe`, built from this repository's source by GitHub
  Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml)) on GitHub-hosted
  runners. `WebView2Loader.dll` is a Microsoft file shipped unmodified.
- **Every signing request is manually approved** by the approver listed below.
- **Team roles**:
  - Committers and reviewers: [KetchupSpicy](https://github.com/sc4fgtk5jk-png)
  - Approvers: [KetchupSpicy](https://github.com/sc4fgtk5jk-png)

### Privacy policy

Kompagnon does not collect personal data and does not read the game's memory or network
traffic. It only sends plain web requests to public services: api.dofusdu.de (daily
Almanax), api.dofusdb.fr (game data, and the map position/direction typed by the user for the
treasure hunt helper), and, only when one is configured, an update URL that answers with the
latest version number. Settings stay on the user's computer
(`%APPDATA%\fr.organiseurdofus.app\`). To uninstall, quit Kompagnon and delete its folder.
