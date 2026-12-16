# Tests de l'interface

`node run.js` ouvre chaque page de `ui/` dans Chrome avec un faux cœur (`stub.js`, qui répond
comme le Rust de Kompagnon, avec les mêmes formes de données) et vérifie les parcours
principaux : fenêtre principale, barre, guide (recherche, quête, /travel, parcours, par zone,
Dofus, Archidex, contrôle des positions), chasse au trésor et carnet PL. Les captures d'écran
vont dans `captures/`.

Prérequis : Node et Playwright (`npm i -g playwright`), Chrome (variable `CHROME` pour un autre chemin).
