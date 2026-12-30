# Contrôles de la 0.61.0

Depuis la racine des sources, sous Windows avec Node 22, curl.exe, Rust, les dépendances Tauri et Edge. Utiliser un profil de test séparé. Le premier relevé interroge uniquement DofusDB. Le catalogue peut évoluer. Conserver les fichiers de cache du relevé pour une comparaison à données identiques.

```powershell
npm ci
node outils/audit-positions.cjs
cargo test --locked --manifest-path src-tauri/Cargo.toml -- --include-ignored
node outils/bilan-positions.cjs
node outils/tests-ui/reprise.cjs
python -X utf8 outils/valider-json.py
python -X utf8 outils/audit-donnees.py
```

Le test du catalogue écrit audit-cache/fiches.json. Le bilan génère couverture.json, audit-positions.csv, sans-destination.csv et cartes-a-verifier.csv. Le test d’interface remplace les appels natifs par des réponses locales. Pour mettre à jour le relevé, utiliser --refresh sur audit-positions.cjs dans une copie propre. L’outil atlas.cjs régénère les index intégrés et doit faire l’objet d’une revue avant intégration.

Le 29 décembre, 191 tests Rust réussis, 15 725 objectifs analysés, 14 442 cartographiables. Les 71 points hors atlas ont reçu 67 accès extérieurs et 4 indications à bord du bateau. Sur les 51 références absentes du catalogue de cartes, 25 ont un repère de remplacement, 4 ont des coordonnées directes et 22 relèvent d’étapes sans trajet sur la carte. Les références restent absentes à la source. Ne pas additionner ces groupes aux 600 inconnus.

Les 1 986 objectifs sans position du relevé initial ont été rapprochés des résultats Web de 645 quêtes. Des recherches supplémentaires par nom de PNJ, monstre et objectif ont complété les résultats. Lors du tri, des mots communs entre le libellé et une phrase des résultats servent à classer les liens. Deux sites qui citent le même point peuvent tous deux parler du départ. Les coordonnées proposées dans le relevé ne sont jamais importées automatiquement.

Pour reproduire le tri hors ligne, après génération de fiches.json, placer index-web.json et anomalies-web.json du ZIP d’audit dans audit-cache et lancer `node outils/suivi-web.cjs`. Le relevé contient des URL et des correspondances numériques, aucun texte des guides. Les positions ajoutées et les accès sont documentés dans reperes_quetes.json, mondes_quetes.json et acces_quetes.json. Le contrôle réévalue le monde, les deux domaines sources et les destinations du guide, mais la vérification du contenu des pages reste manuelle.

## Passage depuis la version précédente

Le test passage_060_061_et_retour extrait le ZIP, remplace les fichiers d’une copie temporaire, charge les réglages, enregistre le chef de moindre initiative et restaure les anciens fichiers. Il compare le contenu de l’exécutable et de la DLL ainsi que les sauvegardes, les raccourcis et les progressions de deux personnages fictifs. Sans variables il utilise des fichiers factices. Pour répéter le contrôle effectué avec les vrais fichiers depuis la racine des sources, définir KOMPAGNON_TEST_060 sur le chemin absolu du dossier de la version 0.60.0 et KOMPAGNON_TEST_ZIP sur le chemin absolu du ZIP de test avant le test Rust. Aucun exécutable de jeu ou de l’application n’est lancé.

Le contrôle visuel hors ligne vérifie aussi la lecture d’une ancienne note, son absence sur une étape ambiguë, la conservation de la réponse par étape et le budget après rechargement. Les paramètres du système et les vraies sauvegardes des joueurs sont hors de ce périmètre.

Le contrôle de livraison utilise Python 3.11 ou supérieur. Exécuter `python outils/verifier-livraison.py --apercu chemin-du-zip` pour la copie de test. L'empreinte doit être placée à côté du ZIP. En CI, le contrôle s’exécute après emballage puis juste avant la publication, sans option --apercu. Il vérifie le nom, les cinq fichiers attendus, l’empreinte, la note, le mode graphique et les réglages du manifeste intégré. Il ne valide pas le démarrage réel.

Avant diffusion, tester en profil Windows isolé le passage de 0.60.0 à la bêta, les raccourcis et sauvegardes, le retour arrière, le coût de la reconnaissance visuelle et le refus de premier plan. Vérifier la signature de version, le manifeste et les notes sur le ZIP GitHub. Un binaire local de même version ne recevra pas nécessairement la version publique automatiquement.
Le fichier recherches-ciblees.csv recense les liens de 233 recherches supplémentaires par objectif. Ces liens sont des pistes à relire. Seules les associations contrôlées dans le registre sont intégrées. Les quatre arrêts en mer sont comptés parmi les étapes variables.

## Contrôles supplémentaires

Le mode hors ligne de la CI utilise une quête fictive et des données de test. Lancer `node outils/tests-ui/reprise.cjs --hors-ligne`. Le mode local sans option vérifie également toutes les fiches du relevé. Les deux modes vérifient les huit fenêtres, les prix, les notes, la simulation, la copie de /travel vers un presse-papiers fictif et la mise en page aux densités émulées 1, 1,25 et 1,5. L’ancien run.js n’est analysé que pour sa syntaxe, ses scénarios interactifs ne sont pas exécutés. La couverture diffère donc du précédent parcours GitHub.

Le paquet de données contient toujours six fichiers. Incrémenter _revision dans positions_connues.json lors d’une nouvelle correction de la base intégrée. Les anciens paquets sans révision peuvent fournir des entrées absentes. Un paquet de même révision ou plus récent peut corriger une entrée. Les index de mondes, les accès et les repères vérifiés du guide restent compilés dans l’application.

## Essais natifs restant à réaliser

Dans une machine Windows de test, conserver les sauvegardes réelles hors de la machine. Démarrer la 0.60.0 sur données fictives, enregistrer deux personnages, une progression et des raccourcis. Contrôler après mise à jour le redémarrage sans console, les raccourcis, le rétablissement des données et la restauration. À chaque échelle réelle de 100 %, 125 % et 150 %, vérifier les sélecteurs et la lecture du diagnostic.

En combat joué manuellement, choisir un chef de faible initiative, observer une victoire puis une défaite. Laisser le bilan affiché. Noter la moyenne et le maximum des dix lectures. Vérifier une seule demande après confirmation, aucune demande quand le chef est absent ou réduit, que l’option est désactivée ou qu’une autre application est devant. En cas de refus Windows, vérifier l’absence de nouvel essai. Ne jamais automatiser les entrées. Aucun de ces essais natifs n’est déduit des tests locaux.

Le relevé sources-1563.csv associe chaque objectif aux pages consultées pour sa quête. La présence de la ligne 20 sert de seuil technique de lisibilité, sans garantir la pertinence. Les correspondances de mots et de coordonnées ne sont pas importées. Les vérifications manuelles portent sur les corrections, pas sur la totalité des pages. La barre, ses boutons et les six onglets sont vérifiés sans clic dans les deux modes.

Revue de 1 528 objectifs. Sur 908 URL interrogées, 209 ont renvoyé un texte avec une ligne 20. Ce seuil ne garantit ni la pertinence ni la version. Les liens non ouverts et les échecs sont distingués. Les rapprochements sont automatisés, les corrections sont vérifiées individuellement. Papycha concerne Touch. Pour le démineur, seul le monde est confirmé, les positions restent alternatives. Pour la maison de l’alchimiste, la cabane avec cristaux rouges correspond à la carte 63964422, et non au village perché. Le test du choix de monde utilise désormais un cas fictif quand le catalogue ne contient plus de cas ambigu.

Revue de 1 449 objectifs dans 511 quêtes. Le fichier revue-1449.csv recense 2 070 adresses interrogées sur 16 sites. Pour 1 889 adresses, la réponse contenait le titre normalisé et au moins un couple de coordonnées. Les codes numériques signalent une erreur HTTP ou une redirection non suivie. Un nombre de coordonnées indique des occurrences sur la page, y compris les répétitions. Une recherche complémentaire a porté sur 71 titres, puis sur 219 objectifs pour lesquels une étape voisine indiquait un point déjà mentionné sur plusieurs sites. Un même guide peut être repris sur plusieurs sites. Les résultats automatiques ne prouvent pas que le point appartient à la bonne étape. Les contrôles individuels ont porté sur les corrections, sans revue manuelle exhaustive du reste. Exemple rejeté, le point de retour chez Mériana ne localise pas le Dark Vlad. Les 114 corrections comprennent 82 destinations et 32 actions sans trajet fixe.

## Revue des 1 335 objectifs

Le relevé revue-1335.csv rassemble les pistes de recherche de chaque objectif et les sources des 337 corrections. 2 314 URL dans les résultats de recherche, 1 305 adresses de guides interrogées par titre de quête. Pour 889 adresses, la réponse atteignait la ligne 20 de la visionneuse. Ce seuil ne garantit ni la lecture complète ni la qualité du guide. Les domaines peuvent reprendre un même guide. Pas de validation manuelle exhaustive du reste. Les corrections comprennent 297 repères et 40 actions sans trajet unique. Les trois prélèvements de la forêt pétrifiée et les trois œuvres du Tanuki suivent l’ordre des objectifs du catalogue.

Après le bilan des positions et le suivi web, exécuter python outils/reste-par-etape.py pour retrouver les objectifs inconnus avec le contexte de leur étape. Le fichier contient 600 lignes dans 302 quêtes. Les objectifs voisins ne constituent pas une preuve de position.

Les tests hors ligne de l’interface couvrent 1 218 objectifs et les états de mise à jour simulés. Le contrôle Windows du manifeste dans le circuit GitHub utilise CreateActCtxW sur le binaire extrait, sans lancer l’application. Exécution distante encore à confirmer.

## Revue des 998 objectifs

Une recherche par quête sur 420 titres, complétée par des recherches ciblées. Les 5 087 URL distinctes figurant dans les résultats ne représentent pas autant de pages lues. Dans revue-998.csv, la colonne des concordances automatiques relève une même paire de coordonnées près d’au moins un mot de l’objectif sur deux domaines. Cette méthode sur les extraits associe parfois le départ de la quête ou un autre personnage à l’objectif. Sur 808 objectifs restants, 571 ont au moins une piste par ce calcul et 361 aucune. Le suivi web historique repose sur un autre corpus. Ces compteurs ne se cumulent pas.

Pour les 53 objectifs localisés, les 55 positions, dont les trois livres de La sorcière exilée, sont présentes dans les deux sources indiquées. Les tonneaux identiques d’Eau courante suivent un parcours proposé. Les choix pour Mulic Bere et le trajet d’accès à la Dimension Obscure sont explicités dans les indications. Les 13 autres objectifs sont des actions sans lieu unique. Les deux domaines ne garantissent pas des auteurs indépendants. La revue du reste n’est pas achevée.


Contrôle dans le navigateur sur 15 725 objectifs, avec essai spécifique des parcours 18861 et 18198. Le premier essai sur 18861 restait bloqué sur le premier livre. Après correction, le contrôle passe successivement par les trois livres et par les deux témoins de 18198. Les tests de données fictives hors ligne portent sur 1 218 objectifs. Les tests du navigateur ne valident pas les raccourcis Windows ni la détection pendant un vrai combat.

Les 361 objectifs sans concordance dans cette passe ont fait l’objet de recherches individuelles supplémentaires. Neuf requêtes ont été reformulées à cause des identifiants internes. Le fichier recherches-361.csv contient 1 827 URL distinctes à relire. Aucun point validé sur cette seule base.


## Revue des 932 objectifs

Le relevé sources-932.csv associe chaque page à ses objectifs. Sur 3 132 adresses consultées automatiquement, 2 704 réponses contenaient un titre reconnu. Une erreur de connexion ou un code HTTP indique une lecture impossible. Une correspondance du titre ne garantit pas la présence d’une solution. La colonne des mots proches signale les termes du libellé rencontrés dans les 64 caractères de part et d’autre d’une coordonnée. Une position située après un libellé peut appartenir à l’objectif suivant. Deux domaines peuvent reprendre un même texte. Le registre ne conserve pas le texte des guides.

Le fichier revue-932.csv distingue les corrections des pistes. Pour les 838 objectifs non résolus, 799 ont au moins une coordonnée candidate sur deux domaines selon ce nouveau critère très large et 39 aucune. Les chiffres du suivi initial reposent sur une méthode différente. La relecture individuelle reste incomplète. Les sources retenues incluent des recherches ciblées en complément du relevé automatique. Les 89 objectifs localisés représentent 92 points de parcours, dont les quatre groupes du sanctuaire des Dragoeufs. Les cinq autres corrections indiquent des pistes impossibles ou une recherche de monstres sans carte unique.

Contrôles du navigateur sur les 15 725 objectifs et sur 1 312 cas hors ligne. Test explicite des quatre groupes de La mère des Dragoeufs, dans le monde 36, avec passage à la prochaine carte après validation. Les contrôles natifs Windows et à distance restent ouverts.


Contrôle supplémentaire des 188 références retenues dans contre-verification-932.csv. Pour les 178 références concernant une position, 161 affichent à nouveau les coordonnées attendues dans le texte brut de la page, 16 ont renvoyé une erreur et une page n’a pas restitué le point. Les 17 dernières avaient fourni les coordonnées dans les résultats de recherche. Une mention supplémentaire est indiquée pour chacune, à titre de piste. Une occurrence numérique ne valide pas à elle seule une étape. Les dix autres références concernent cinq actions sans destination.


## Revue des 838 objectifs

Le relevé revue-838.csv compare les indices du relevé précédent aux coordonnées du départ et des objectifs immédiatement voisins dans la même étape. Cette comparaison porte sur les couples de coordonnées, sans distinction de monde. Une coïncidence peut être légitime, notamment si plusieurs actions ont lieu dans une même salle. Sur 808 objectifs encore inconnus, 39 n’ont aucune piste issue de ce filtre, 182 ont seulement des pistes identiques aux voisines ou au départ et 587 ont d’autres pistes. La comparaison automatique ne remplace pas la relecture individuelle des guides.

Les recherches ciblées ont conduit à 24 objectifs avec 28 positions et 6 actions sans trajet unique. La carte 19329 désigne le point d’accès au monticule, distinct de la carte intérieure 19330. Le parcours des cinq arbres de Petit Repas de Nowel est testé en vérifiant la destination transmise à la carte après chaque validation. Contrôle du catalogue de 15 725 objectifs dans le navigateur.

Contrôle de 1 342 cas hors ligne. Sur 48 références liées aux positions, la relecture automatique retrouve les coordonnées dans 45 cas. Les pages Dofuthèque des objectifs 8784, 18063 et 18067 étaient visibles en extrait mais inaccessibles à la seconde lecture. Une troisième référence par objectif figure dans contre-verification-838.csv. Les douze autres références concernent six actions sans trajet unique.

## Revue des 808 objectifs

Une requête par objectif a fourni 4 835 URL distinctes. sources-808.csv répertorie les résultats de recherche, sans garantie de lecture intégrale. revue-808.csv distingue les corrections des pistes automatiques. Parmi les 755 inconnus, 22 sans accord de deux domaines, 106 avec le départ ou un voisin seulement, et 627 avec d’autres pistes. Aucun accord numérique seul ne valide un trajet.

46 objectifs localisés et 7 sans trajet fixe. Le repère 18868 est corrigé séparément, de [27,-86] à [27,-88] pour entrer dans le livre. Sur 116 références, 19 concernent les actions sans lieu fixe, 93 contiennent les coordonnées et quatre nécessitent une interprétation. Pour 15095, une carte à gauche du zaap [-83,-15] correspond à [-84,-15]. Pour 15778 et 15780, la mention du sanctuaire de Martalo est complétée par deux références chiffrées. Voir contre-verification-808.csv.

Contrôle hors ligne sur 1 395 cas et vérification de quatre parcours dynamiques dans le navigateur. Les essais natifs Windows restent ouverts.

## Retour au chef et reprise des 755 objectifs

191 tests Rust réussis, dont le changement de membre pendant la lecture, la sortie d’équipe, les résultats persistants et une confirmation trop tardive. La limite de cinq secondes est un choix de prudence à tester sur machine lente. La dernière vérification de premier plan et la demande Windows sont deux opérations distinctes. Les changements entre deux observations peuvent échapper à la détection. Aucun essai en combat réel.

Le fichier revue-755.csv réutilise les extraits de sources-808.csv et contrôle les sept changements. Les neuf cartes des objectifs 8682, 12249, 12250, 12255 et 14453 figurent sur deux pages chacune. Pour 8567 et 8568, les extraits Dofuthèque confirment la mobilité de l’Orpailleur mais la seconde consultation directe de cette page a échoué. Les 748 autres objectifs restent inconnus. 22 sans accord numérique, 106 avec seulement des voisins ou un départ, 620 avec d’autres pistes. Les parcours précédemment testés sont complétés par les cinq poudres de Regrets d’éternailes.

Le fichier indices-748.csv signale 107 couples objectif et carte à examiner. Un mot avec majuscule issu du libellé précède les coordonnées dans les 35 caractères sur au moins deux domaines. Ce filtre inclut de faux positifs, notamment la taverne pour 14505. Aucune insertion automatique. Les cinq parcours du navigateur ont réussi sur le catalogue complet et dans les 1 402 cas hors ligne.

## Revue des 748 objectifs

Les nouvelles recherches par objectif renvoient 3 596 URL distinctes dans sources-748.csv. En parallèle, pages-748.csv contrôle les liens de la recherche précédente sur ces mêmes objectifs. Filtre de domaine et titre ou identifiant, 3 205 URL testées, 2 858 pages récupérées. Le repérage lexical est automatique. Le tri de 700 objectifs signale 194 pistes uniques, 112 multiples et 394 sans accord hors voisinage. Une piste unique peut être fausse, par exemple la bibliothèque de départ pour 3594 ou la taverne pour 2773. Ne pas importer ces indices.

26 objectifs localisés, 29 cartes et 22 indications de parcours sans trajet unique, y compris les dialogues intérieurs et les variantes par alignement. Les 52 références des objectifs localisés ont été relues pour les coordonnées. Pour 7 références des autres étapes, Dofuthèque était visible en extrait mais la lecture directe a échoué. Voir complements-748.csv pour les autres pages consultées. Pour 19754, une source désigne deux fois la tombe pourpre. Les deux tombes et les deux fleurs sont confirmées sur la même carte, sans attribuer un nom de couleur à la seconde dans la note.

191 tests Rust réussis, sept parcours multi-cartes dont les enquêtes Bworks et Porkass, 15 725 objectifs contrôlés dans le navigateur et 1 450 cas hors ligne. Les tests natifs et la publication restent ouverts.

## Revue des 700 objectifs

Les recherches sur chaque objectif ont renvoyé 4 667 URL distinctes. Les liens ne constituent pas une validation. Le fichier pages-700.csv distingue les pages consultées automatiquement, les relevés précédents réutilisés, les liens exclus du filtre de domaine ou de titre et les échecs de lecture. Dans l’audit extrait, lancer python verifier-revue-700.py pour contrôler les populations, les positions et les sources puis reconstruire tri-600.csv. Le tri exclut les coordonnées déjà présentes ailleurs dans la quête, même si elles peuvent être légitimes. Il regroupe trois sites dont les textes se recoupent. Aucune piste n’est intégrée par ce calcul.

72 destinations dont des accès extérieurs, 28 actions sans destination unique. Les deux itinéraires de patrouille et d’accès à la piste d’envol passent par la même grille. Pour 14368, les références de la quête Les Ninsoumis servent à identifier la piste parmi les lieux de Lâches de glace. Pour 14006, les guides divergent sur les cartes souterraines, seul l’accès commun est affiché. Pour 1593, Fournesol oriente vers Thierry Celeux, rencontré à l’objectif suivant. Pour 15084, Kerubim est le spécialiste et la cave est une autre étape.

Sur 205 références, 56 concernent des étapes sans trajet unique. La relecture automatique retrouve les coordonnées dans 146 cas. La page Dofuthèque de 3949 n’a pas pu être rechargée et la coordonnée pour chacun des objectifs 7253 et 18103, visible dans l’extrait Matrix Hub, n’apparaît pas dans sa page textuelle téléchargée. Deux autres sources chiffrées ont été relues pour chacun des trois cas.

La vérification de 7253 comprend une troisième source dans le relevé de contrôle, en plus des deux liens intégrés à la fiche. Le catalogue et les archives conservent leurs liens initiaux. 2 596 pages distinctes ont été récupérées ou réutilisées pour le tri sur 4 667 URL. Les autres liens sont hors filtre ou indisponibles. L’examen automatique n’équivaut pas à une relecture individuelle. Sur 600 objectifs restants, le filtre renforcé en isole 67 avec une piste, 32 avec plusieurs et 501 sans correspondance suffisante. Ce comptage est indépendant des concordances du suivi historique.

Validation locale sur 191 tests Rust et 16 fichiers JSON, 15 725 objectifs dans le navigateur et 1 550 cas hors ligne. Les tests de migration et de retour utilisent des copies et des données fictives.

Le huitième parcours vérifié dans le navigateur couvre les deux pièges de Dans la gueule du trankilou et la carte du piège disparu. Le repère 19670 de Patt patrouille mène à l’échelle dans les égouts et 19671 indique le dialogue immédiat à la sortie. Le jalon intermédiaire 19688 reste sans point précis. Les trois sels 4767 à 4769 ne sont pas affectés automatiquement, car deux dépôts se trouvent sur une carte et le troisième sur une autre, sans correspondance confirmée pour chaque nom.

Le neuvième parcours testé suit le bois sinistre puis le façonnage du pieu dans Le mort dans l’âme. Les deux alignements de Moon ont été vérifiés séparément. Pour La dernière pierre, la recherche élargie a retrouvé les pages d’Azogzog et de Krowbe Jondon absentes des résultats initiaux. Les références retenues figurent dans revue-700.csv. Le détail des contrôles automatiques des liens restants se trouve dans verification-600.csv. Un titre ou un libellé identique ne garantit pas que la page attribue des coordonnées à cette action.
