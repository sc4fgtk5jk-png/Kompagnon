## Tizécaille 0.61.12

- Sauvegardes locales · Les écritures dans un même fichier sont sérialisées. Une ancienne copie des réglages ne remplace plus un état plus récent déjà en mémoire.
- Une copie .bak est créée lors des enregistrements des réglages, de la progression, des carnets PL et chasse, des indices personnels, des positions, des notes et de la checklist. Elle conserve une seule version de secours.
- Si le fichier manque ou présente un format invalide, Tizécaille charge la copie valide disponible et affiche une alerte. Vérifie les dernières modifications avant de sauvegarder. La copie peut dater de l’enregistrement précédent.
- Les fichiers endommagés sont mis de côté au prochain enregistrement. En cas d’échec, vérifie l’espace libre et les droits du dossier, puis réessaie.
- Aucun changement des raccourcis ni des règles de combat.
