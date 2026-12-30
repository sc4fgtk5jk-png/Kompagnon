// Faux window.__TAURI__ : répond comme le cœur Rust de Kompagnon (mêmes formes de données).
(({ dofus, evenements }) => {
  const appels = [];
  window.__appels = appels;
  const ecouteurs = {};
  const declencher = (nom, payload) => { if (nom === "perso-actif" && payload) window.__persoDevant = payload; for (const cb of ecouteurs[nom] || []) cb({ event: nom, payload }); };
  window.__declencher = declencher;
  let config = {
    persos: [
      { nom: "Cra", raccourci: "Alt+Digit1", initiative: 0, actif: true, couleur: "#3b9cff" },
      { nom: "Eni", raccourci: "", initiative: 0, actif: true, couleur: "#4cd964" },
      { nom: "Enu", raccourci: "", initiative: 0, actif: false, couleur: "#ff4d4d" },
    ],
    raccourci_suivant: "F2", raccourci_precedent: "F1", raccourci_recherche: "Ctrl+Space", raccourci_objectif: "Ctrl+Shift+KeyO", raccourci_overlay: "Ctrl+Shift+KeyH", raccourci_clic_travers: "Ctrl+Shift+KeyJ", barre_visible: true, focus_auto: true, ordre_auto: true,
    opacite_barre: 90, barre_compacte: false, barre_verticale: false, guide_visible: true, opacite_guide: 95,
    voix_guide: false, voix_nom: "", annonce_tour: false,
    mixeur_actif: true, mixeur_niveau: 15, mixeur_fondu_ms: 200, mixeur_persos: { Enu: { jamais_baisser: true, niveau: null } },
    cadres_visibles: true, couleurs_cadres: ["#3b9cff", "#4cd964", "#ff4d4d", "#ffd23f"], nom_cadres: "haut", epaisseur_cadres: 3,
    pl_visible: false, chasse_visible: false, carte_visible: false, position_auto: true, overlays_par_perso: true, guide_persos: ["Cra"], chasse_persos: [],
    vignettes_visible: true, vignettes_verticale: false, vignettes_taille: 220, vignettes_cacher_actif: false,
    // MAJ auto coupée dans les tests (sauf window.__majAuto) : sinon elle partirait au démarrage.
    maj_auto: !!window.__majAuto, maj_auto_sauf: window.__majAutoSauf || "",
    garde_deco: true, anti_veille: false, anti_veille_ecran: false, rappel_pause_min: 0,
    maj_url: "https://api.github.com/repos/sc4fgtk5jk-png/Kompagnon/releases/latest",
  };
  // Fausse synthèse vocale : mêmes noms de voix que Edge/WebView2 sous Windows 11.
  const paroles = [];
  window.__paroles = paroles;
  const voix = [
    { name: "Microsoft Hortense - French (France)", lang: "fr-FR" },
    { name: "Microsoft Denise Online (Natural) - French (France)", lang: "fr-FR" },
    { name: "Microsoft Ariane Online (Natural) - French (Switzerland)", lang: "fr-CH" },
    { name: "Microsoft Zira - English (United States)", lang: "en-US" },
  ];
  const fausseSynthese = {
    getVoices: () => voix,
    speak: (u) => paroles.push({ texte: u.text, voix: u.voice ? u.voice.name : null }),
    cancel: () => paroles.push({ coupe: true }),
    addEventListener: () => {},
  };
  Object.defineProperty(window, "speechSynthesis", { value: fausseSynthese, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  // Voix naturelles : le Rust renvoie un MP3 en base64 ; ici on note la demande et le son joué.
  window.__naturelles = [];
  window.__sons = [];
  window.Audio = function (src) {
    this.src = src;
    this.play = () => { window.__sons.push(src); setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
    this.pause = () => window.__sons.push("pause");
  };
  const stockage = { progression: window.__progressionDepart || {}, positions: {}, pl: { session: null, archives: [], suivis: [] }, chasse: {} };
  const base = { indices: { "Ancre dorée": [[-20, -36]], "Dessin de pomme": [[-25, -40], [3, 3]] } };
  const quetes = {
    101: { id: 101, nom: "L'éveil du Tofu", niveau: 12 },
    102: { id: 102, nom: "Le Tofu perdu", niveau: 8 },
    103: { id: 103, nom: "Premiers pas", niveau: 1 },
    104: { id: 104, nom: "Tofu ou pas Tofu", niveau: 15 },
  };
  const quete101 = {
    id: 101, nom: "L'éveil du Tofu", niveau: 12, sous_zones: [821],
    etapes: [
      { id: 1, nom: "Un drôle d'oiseau", description: "Un Tofu a besoin d'aide.", objectifs: [
        { id: 11, texte: "Aller voir Bob le PNJ", x: 3, y: -5, monde: 1, origine: "jeu", positions: [], donjon: null, indice: null, quete_liee: null },
        { id: 12, texte: "Vaincre x3 Tofu", x: null, y: null, origine: null, positions: [], donjon: null, indice: "Se trouve : Champs d'Astrub, Forêt d'Astrub", quete_liee: null },
        { id: 13, texte: "Récupérer 2 paquetages", x: -1, y: 4, origine: "guide", positions: [[-1, 4], [0, 6]], donjon: null, indice: null, quete_liee: null },
      ] },
      { id: 2, nom: "Retour au calme", description: "", objectifs: [
        { id: 21, texte: "Finir la quête Premiers pas", x: null, y: null, origine: null, positions: [], donjon: null, indice: null, quete_liee: 103 },
        { id: 22, texte: "Rapporter 1 âme de Tofu Royal à Bob.", x: null, y: null, origine: null, positions: [], donjon: "Donjon des Tofus", indice: null, quete_liee: null },
        { id: 23, texte: "Apporter x2 Potion de Tofu à Bob le PNJ", x: null, y: null, origine: null, positions: [], donjon: null, indice: null, quete_liee: null, objets: [{ id: 8000, quantite: 2 }] },
      ] },
    ],
    prerequis: { niveau: 10, quetes: [103], au_choix: [[102, 104]] },
    objets: [[289, 3]],
  };
  // Minuteurs : même logique que minuteurs.rs (en plus simple).
  window.__minuteurs = window.__minuteursDepart || [];
  window.__archives = window.__archivesDepart || [];
  function archiverMinuteur(m, reelleMs, fin, issue) {
    const r = Math.max(0, Math.min(reelleMs, m.duree_s * 1000));
    const id = window.__archives.reduce((x, a) => Math.max(x, a.id), 0) + 1;
    window.__archives.push({ id, nom: m.nom, categorie: m.categorie, perso: m.perso, duree_s: m.duree_s, duree_reelle_s: Math.floor(r / 1000), debut_ms: fin - r, fin_ms: fin, issue });
    declencher("minuteurs-archives-maj", JSON.parse(JSON.stringify(window.__archives)));
  }
  const ecoule = (m, t) => m.fin_ms ? Math.max(0, m.duree_s * 1000 - (m.fin_ms - t)) : (m.reste_ms != null ? Math.max(0, m.duree_s * 1000 - m.reste_ms) : null);
  function diffuserMinuteurs() { declencher("minuteurs-maj", JSON.parse(JSON.stringify(window.__minuteurs))); return JSON.parse(JSON.stringify(window.__minuteurs)); }
  function actionMinuteur(id, action) {
    const l = window.__minuteurs;
    const i = l.findIndex((m) => m.id === id);
    if (i < 0) throw "Ce minuteur n'existe plus.";
    const m = l[i], t = Date.now();
    if (action === "supprimer") window.__minuteurs = l.filter((x) => x.id !== id);
    else if (action === "archiver") { const e = ecoule(m, t); window.__minuteurs = l.filter((x) => x.id !== id); if (e != null) archiverMinuteur(m, e, t, "archive"); else if (!window.__archives.some((a) => a.nom === m.nom && a.perso === m.perso)) archiverMinuteur(m, 0, t, "archive"); }
    else if (action === "demarrer") { m.fin_ms = t + m.duree_s * 1000; m.reste_ms = null; m.fini = false; }
    else if (action === "pause") { if (m.fin_ms) { m.reste_ms = Math.max(0, m.fin_ms - t); m.fin_ms = null; } }
    else if (action === "reprendre") { if (m.reste_ms != null) { m.fin_ms = t + m.reste_ms; m.reste_ms = null; } }
    else if (action === "arreter") { const e = ecoule(m, t); if (e != null) archiverMinuteur(m, e, t, "arrete"); m.fin_ms = null; m.reste_ms = null; m.fini = false; }
    else if (action === "vu") m.fini = false;
    else if (action === "rappel") { m.fini = false; m.fin_ms = t + 300000; }
    else if (action === "son") m.son = !m.son;
    return diffuserMinuteurs();
  }
  function repondre(cmd, a) {
    switch (cmd) {
      case "minuteurs": return JSON.parse(JSON.stringify(window.__minuteurs));
      case "creer_minuteur": {
        if (!a.nom.trim()) throw "Donne un nom au minuteur (ex. Enclos Cra).";
        const id = window.__minuteurs.reduce((x, m) => Math.max(x, m.id), 0) + 1;
        window.__minuteurs.push({ id, nom: a.nom.trim(), duree_s: a.dureeS, categorie: a.categorie || "", perso: a.perso || "", repete: !!a.repete, son: a.son !== false, fin_ms: Date.now() + a.dureeS * 1000, reste_ms: null, fini: false, fini_a: null });
        return diffuserMinuteurs();
      }
      case "action_minuteur": return actionMinuteur(a.id, a.action);
      case "minuteurs_archives": return JSON.parse(JSON.stringify(window.__archives));
      case "supprimer_archives": {
        window.__archives = a.tout ? [] : window.__archives.filter((x) => !a.ids.includes(x.id));
        declencher("minuteurs-archives-maj", JSON.parse(JSON.stringify(window.__archives)));
        return JSON.parse(JSON.stringify(window.__archives));
      }
      case "cacher_alerte": window.__alerteCachee = (window.__alerteCachee || 0) + 1; return null;
      case "alertes_sauvegarde": return (window.__alertesSauvegarde || []).splice(0);
      case "lire_config": return JSON.parse(JSON.stringify(config));
      case "reglage_fermeture": config.fermeture = a.choix; return null;
      case "choix_fermeture": if (a.retenir) config.fermeture = a.choix; return null;
      // Surveillance (gardien, temps de jeu, anti-veille) : mêmes formes que surveillance.rs.
      case "temps_de_jeu": {
        const iso = (dec) => { const d = new Date(); d.setDate(d.getDate() + dec); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
        return {
          jours: window.__tempsVide ? [] : [
            { jour: iso(0), persos: { Cra: { devant: 4500, connecte: 7200 }, Eni: { devant: 1800, connecte: 7200 }, Enu: { devant: 0, connecte: 3000 } } },
            { jour: iso(-1), persos: { Cra: { devant: 9000, connecte: 10800 }, Eni: { devant: 3600, connecte: 10800 } } },
            { jour: iso(-3), persos: { Cra: { devant: 1200, connecte: 1800 } } },
          ],
          session_min: 47,
          anti_veille_actif: !!config.anti_veille,
          alertes: window.__alertesGarde || [],
        };
      }
      case "reglage_surveillance":
        config.garde_deco = a.garde; config.anti_veille = a.antiVeille; config.anti_veille_ecran = a.ecran; config.rappel_pause_min = a.pauseMin;
        declencher("config-maj", JSON.parse(JSON.stringify(config))); return null;
      case "effacer_alertes": window.__alertesGarde = []; return null;
      case "enregistrer_config": config = a.config; declencher("config-maj", config); return null;
      case "fm_chercher": return /bouf/i.test(a.texte) ? [{ id: 2411, nom: "Coiffe du Bouftou", niveau: 20, image: null }] : [];
      case "fm_objet": return { id: a.id, nom: "Coiffe du Bouftou", niveau: 20, image: null, lignes: [
        { effet: 118, nom: "Force", min: 16, max: 20, poids: 1, carac: 10 },
        { effet: 126, nom: "Intelligence", min: 16, max: 20, poids: 1, carac: 15 },
        { effet: 125, nom: "Vitalité", min: 21, max: 30, poids: 0.2, carac: 11 },
        { effet: 115, nom: "% Critique", min: 1, max: 3, poids: 10, carac: 18 },
        { effet: 157, nom: "Force", min: 1, max: 5, poids: -0.5, carac: 10 } ] };
      case "metiers_liste": return [{id:75,nom:"Parchomage"},{id:78,nom:"Bestiologue"},{id:44,nom:"Forgemage"},{ id: 28, nom: "Paysan" }, { id: 11, nom: "Forgeron" }];
      case "metier_detail": return { id: a.id, recettes: [
        { id: 468, nom: "Pain d'Incarnam", niveau: 1, ingredients: [{ id: 289, nom: "Blé", quantite: 4 }] },
        { id: 399, nom: "Huile de Sésame", niveau: 1, ingredients: [{ id: 287, nom: "Sésame", quantite: 3 }] },
        { id: 1, nom: "Pain aux Céréales", niveau: 20, ingredients: [{ id: 400, nom: "Orge", quantite: 2 }, { id: 289, nom: "Blé", quantite: 2 }] },
        { id: 2, nom: "Pain de Seigle", niveau: 40, ingredients: [{ id: 533, nom: "Seigle", quantite: 5 }] } ],
        recoltes: [{ niveau: 1, id: 289, nom: "Blé" }, { niveau: 20, id: 400, nom: "Orge" }, { niveau: 40, id: 533, nom: "Seigle" }] };
      case "reponses_dialogue": window.__appelsRepliques = (window.__appelsRepliques || []).concat([a]); return /Bob/.test(a.pnj) ? ["Je cherche mon Tofu", "Il est parti par là"] : [];
      case "lister_fenetres": return window.__fenetres || [
        { hwnd: 1001, titre: "Cra - Crâ - 3.4.1 - Release", jeu: "Dofus" },
        { hwnd: 1002, titre: "Eni - Eniripsa - 3.4.1 - Release", jeu: "Dofus" },
        { hwnd: 1003, titre: "Enu - Enutrof - 3.4.1 - Release", jeu: "Dofus" },
      ];
      case "perso_devant": return window.__persoDevant || "Cra";
      case "aller_a": declencher("perso-actif", a.nom); return null;
      case "classer_selon_combat": return "Team classée selon le combat : Cra → Eni";
      case "reglage_cadres": config.cadres_visibles = a.visibles; if (a.position) config.nom_cadres = a.position; declencher("config-maj", config); return null;
      case "couleur_perso": { const p = config.persos.find((q) => q.nom === a.nom); if (p) p.couleur = a.couleur; declencher("config-maj", config); return null; }
      case "afficher_guide": config.guide_visible = a.visible; declencher("config-maj", config); return null;
      case "afficher_pl": config.pl_visible = a.visible; declencher("config-maj", config); return null;
      case "afficher_chasse": config.chasse_visible = a.visible; declencher("config-maj", config); return null;
      case "reglage_barre": config.barre_compacte = a.compacte; config.barre_verticale = a.verticale; declencher("config-maj", config); return null;
      case "reglage_barre_etat": config.barre_etat = a.etat; config.barre_compacte = a.etat === "reduite"; declencher("config-maj", JSON.parse(JSON.stringify(config))); return null;
      case "reglage_barre_options": config.barre_repli_s = a.repliS; config.barre_boutons = a.boutons; config.barre_aimantee = a.aimantee; declencher("config-maj", JSON.parse(JSON.stringify(config))); return null;
      case "reglage_overlay": config.overlay_compact = a.compact; config.overlay_opacite = a.opacite; declencher("config-maj", JSON.parse(JSON.stringify(config))); return null;
      case "reglage_clic_travers": config.overlay_clic_travers = a.actif; declencher("clic-travers", a.actif); return null;
      case "reglage_ancienne_interface": config.ancienne_interface = a.active; return null;
      case "reglage_donjon_detection": config.donjon_detection = a.mode; return null;
      case "donjon_ouvrir_fiche": return null;
      case "mode_sur": return JSON.parse(JSON.stringify(window.__modeSur || { incidents: [], rapport: null }));
      case "reactiver_fonction": window.__modeSur = { incidents: (window.__modeSur || { incidents: [] }).incidents.filter((i) => i.cle !== a.cle), rapport: null }; return null;
      case "etat_donnees": return { secours: window.__secours || null };
      case "donjons_liste": return [
        { id: 1, nom: "Cour du Bouftou Royal", niveau: 30, boss: [147] },
        { id: 2, nom: "Château Ensablé", niveau: 40, boss: [229] },
        { id: 3, nom: "Antre du Kralamoure Géant", niveau: 140, boss: [423] },
        { id: 220, nom: "Échos Hiératiques", niveau: 200, boss: [8378] },
        { id: 211, nom: "Arène Vitrifiée (Aventure)", niveau: 30, boss: [8383] },
      ];
      case "donjons_rediges": return [1, 211];
      case "donjon_fiche": if (a.id === 220) throw "Impossible de joindre DofusDB : vérifie ta connexion internet."; return {
        id: a.id, nom: "Cour du Bouftou Royal", niveau: 30, niveau_min: 20, salles: 5, entree: [-4, -2],
        cle: [[1568, "Clef du Donjon des Bouftous", 1]],
        boss: [{ id: 147, nom: "Bouftou Royal", image: "", niveau: 50, pv: 1300, pa: 8, pm: 5,
          resistances: { neutre: 35, terre: 20, feu: 20, eau: 25, air: 5 }, faiblesses: ["air"],
          sorts: [["Bouftonade", "Dommages Terre en zone."]], particularites: ["ne peut pas être poussé ni attiré"] }],
        monstres: [{ id: 101, nom: "Bouftou", niveau: 10, pv: 80, faiblesses: ["feu"], particularites: [] }, { id: 134, nom: "Boufton blanc", niveau: 6, pv: 40, faiblesses: ["eau"], particularites: ["invoque (jusqu'à 1 à la fois)"] }],
        succes: [{ id: 37, nom: "Cour du Bouftou Royal", description: "Vaincre le Bouftou Royal." }, { id: 658, nom: "Bouftou Royal (Prudent)", description: "Vaincre le Bouftou Royal dans son donjon en validant le challenge [challenge,121]." }],
        defis: [{ succes: 658, nom: "Prudent", condition: "Les combattants alliés ne doivent jamais finir leur tour sur une cellule adjacente à celle d'un ennemi.", conseil: "Ne finis jamais ton tour au contact d'un ennemi." }],
        strategie: ["Niveau conseillé 30 (minimum 20), 5 salles.", "Éléments à jouer : air. Compose ta team avec des persos qui tapent dans ces éléments."],
        guide: a.id === 1 ? { resume: "Tuer les Boufton d'abord, puis le boss." } : null,
      };
      case "ouvrir_kompagnon": window.__ouvertKompagnon = a.onglet || "principale"; return null;
      case "afficher_vignettes": config.vignettes_visible = a.visible; declencher("config-maj", JSON.parse(JSON.stringify(config))); return null;
      case "reglage_vignettes":
        config.vignettes_verticale = a.verticale; config.vignettes_taille = a.taille; config.vignettes_cacher_actif = a.cacherActif;
        declencher("config-maj", JSON.parse(JSON.stringify(config))); return null;
      // Comme Windows : la taille de la zone cliente de chaque fenêtre Dofus (ici 4/3 pour Eni).
      case "placer_vignettes": return a.cases.map((c) => ({ hwnd: c.hwnd, largeur: 1600, hauteur: c.hwnd === 1002 ? 1200 : 900 })).reverse();
      case "opacite_guide": config.opacite_guide = a.valeur; return null;
      case "lire_voix_naturelle":
        if (window.__naturellePanne) throw "connexion impossible";
        window.__naturelles.push({ texte: a.texte, voix: a.voix });
        return "SUQz";
      case "reglage_mixeur": config.mixeur_actif = a.actif; config.mixeur_niveau = a.niveau; config.mixeur_fondu_ms = a.fonduMs; return null;
      case "reglage_mixeur_perso": {
        delete config.mixeur_persos[a.nom];
        if (a.jamaisBaisser || a.niveau !== null) config.mixeur_persos[a.nom] = { jamais_baisser: a.jamaisBaisser, niveau: a.niveau };
        return null;
      }
      case "pause_mixeur": window.__mixeurPause = a.pause; declencher("mixeur-pause", a.pause); return a.pause;
      case "etat_mixeur": {
        const bas = window.__mixeurPause || !config.mixeur_actif ? 100 : config.mixeur_niveau;
        return { pause: !!window.__mixeurPause, persos: [
          { perso: "Cra", pourcent: 100, devant: true },
          { perso: "Eni", pourcent: config.mixeur_persos.Eni && config.mixeur_persos.Eni.niveau !== null ? config.mixeur_persos.Eni.niveau : bas, devant: false },
          { perso: "Enu", pourcent: 100, devant: false },
        ] };
      }
      case "reglage_maj_auto": config.maj_auto = a.active; return null;
      case "version_precedente": return window.__versionPrecedente || null;
      case "revenir_version_precedente": return window.__versionPrecedente;
      case "ouvrir_sauvegardes": return null;
      case "tester_notif": window.__notifTest = a.sujet; return null;
      case "reglage_notif": config.notif_sujet = a.sujet; config.notif_deco = a.deco; config.notif_tour = a.tour; config.notif_absent_min = a.absentMin; return null;
      case "reglage_voix": config.voix_guide = a.active; if (a.nom !== undefined && a.nom !== null) config.voix_nom = a.nom; return null;
      case "reglage_annonce_tour": config.annonce_tour = a.active; declencher("config-maj", config); return null;
      case "verifier_maj": return window.__majManuelle
        ? { version: "0.37", url: "https://github.com/sc4fgtk5jk-png/Kompagnon/releases/tag/v0.37.0", notes: "Test du bandeau", installable: false }
        : { version: window.__majVersion || "0.37", url: "https://github.com/sc4fgtk5jk-png/Kompagnon/releases/download/v0.37.0/Kompagnon-0.37.0-Windows.zip", notes: "Test du bandeau", installable: true };
      case "installer_maj":
        declencher("maj-progression", { etape: "telechargement", recu: 0, total: 3145728 });
        declencher("maj-progression", { etape: "telechargement", recu: 1572864, total: 3145728 });
        window.__progressionVue = document.getElementById("maj-etat") && document.getElementById("maj-etat").textContent;
        if (window.__majEchec) throw "Mise à jour impossible : téléchargement coupé";
        declencher("maj-progression", { etape: "installation", recu: 0, total: null });
        declencher("maj-progression", { etape: "redemarrage", recu: 0, total: null });
        return null;
      case "vient_d_etre_mis_a_jour": return !!window.__apresMaj;
      case "almanax_semaine": {
        const noms = ["Plume de Tofu", "Laine de Bouftou", "Bave de Bouftou", "Patte d'Arakne", "Poils de Milimulou", "Cuir de Larve", "Graine de Sésame"];
        const [y, m, d] = a.debut.split("-").map(Number);
        return noms.map((nom, i) => {
          const j = new Date(y, m - 1, d + i);
          const iso = j.getFullYear() + "-" + String(j.getMonth() + 1).padStart(2, "0") + "-" + String(j.getDate()).padStart(2, "0");
          return { date: iso, offrande: nom, quantite: i + 2, bonus: "Bonus du jour n°" + (i + 1) + " : un très long texte de bonus pour vérifier que la ligne reste compacte sans déborder", bonus_detail: "Butin", kamas: 1000 * (i + 1), image: "" };
        });
      }
      case "almanax": return { date: a.date, offrande: "Plume de Tofu", quantite: 7, bonus: "Plus de butin en combat", bonus_detail: "Butin", kamas: 12345, image: "" };
      case "lire_progression": return stockage.progression;
      case "ecrire_progression": stockage.progression = a.progression; return null;
      case "lire_donnees": return stockage[a.nom] || {};
      case "ecrire_donnees": stockage[a.nom] = a.valeur; return null;
      case "lire_pl": return stockage.pl;
      case "ecrire_pl": stockage.pl = a.carnet; return null;
      case "lire_chasse": return stockage.chasse;
      case "ecrire_chasse": stockage.chasse = a.carnet; return null;
      case "chercher_quetes": return Object.values(quetes).filter((q) => q.nom.toLowerCase().includes(a.texte.toLowerCase().trim()));
      case "charger_quete": return a.id === 101 ? quete101 : { ...quete101, ...quetes[a.id], etapes: [quete101.etapes[0]], prerequis: { niveau: null, quetes: [], au_choix: [] }, objets: [] };
      case "resumes_quetes":
        if (window.__testZone === "panne") throw Error("DofusDB 500");
        if (window.__testZone === "attente") return new Promise(resolve => { window.__finZone = () => resolve([]); });
        return a.ids.filter(id=>window.__testZone !== "partiel" || id !== 102).map((id) => quetes[id] || { id, nom: "Quête " + id, niveau: 1 });
      case "quetes_debloquees": return [quetes[104]];
      case "parcours_quete": return [
        { id: 103, nom: "Premiers pas", niveau: 1, au_choix_parmi: 0 },
        { id: 102, nom: "Le Tofu perdu", niveau: 8, au_choix_parmi: 2 },
        { id: 101, nom: "L'éveil du Tofu", niveau: 12, au_choix_parmi: 0 },
      ];
      case "categories_quetes": return [{ id: 1, nom: "Astrub", quetes: [101, 102] }, { id: 2, nom: "Incarnam", quetes: [103] }];
      case "envoyer_avis": window.__avis = (window.__avis || []).concat([a]); return null;
      case "ecrans_liste": return [{ index: 0, nom: "Écran 1 (DISPLAY1)", largeur: 1920, hauteur: 1080, principal: true }, { index: 1, nom: "Écran 2 (DISPLAY2)", largeur: 2560, hauteur: 1440, principal: false }];
      case "envoyer_sur_ecran": window.__envoiEcran = a; return 4;
      case "recherche_objets":
        return /potion/i.test(a.texte) ? [{ genre: "objet", nom: "Potion de Tofu", detail: "Niv. 20 · nom copié", id: 8000, source: "dofusdb", cle: "", x: null, y: null }] : [];
      case "details_objets": {
        const base = {
          8000: { id: 8000, nom: "Potion de Tofu", niveau: 20, image: null, butins: [],
            recette: { metier: "Alchimiste", niveau: 20, ingredients: [
              { id: 289, nom: "Plume de Tofu", quantite: 5, craftable: false },
              { id: 311, nom: "Eau potable", quantite: 1, craftable: true }] } },
          289: { id: 289, nom: "Plume de Tofu", niveau: 1, image: null, recette: null, butins: ["Tofu", "Tofu Royal"] },
          15331: { id: 15331, nom: "Pépite aurifère", niveau: 150, image: null, recette: null, butins: ["Phossile (Mine de Sakaï)"] },
          311: { id: 311, nom: "Eau potable", niveau: 5, image: null, butins: [],
            recette: { metier: "Alchimiste", niveau: 1, ingredients: [{ id: 1, nom: "Fiole vide", quantite: 1, craftable: false }] } },
        };
        window.__detailsDemandes = (window.__detailsDemandes || 0) + 1;
        return a.ids.map((id) => base[id] || { id, nom: "Objet " + id, niveau: null, image: null, recette: null, butins: [] });
      }
      case "aide_objectif":
        window.__aides = (window.__aides || []).concat([a]);
        return /paquetages/.test(a.texte)
          ? { pnj: "Vous allez récupérer 2 de ces pépites, les faire fondre dans un moule.", objets: [{ id: 15331, quantite: 2 }] }
          : { pnj: null, objets: [] };
      case "noms_objets": return a.ids.map((id) => [id, "Plume de Tofu"]);
      case "verifier_positions":
        declencher("verification-progres", [1, 2]); declencher("verification-progres", [2, 2]);
        return { quetes: 4, objectifs: 9, avec_position: 6, monstres_avec_zone: 2, incompletes: [{ id: 101, nom: "L'éveil du Tofu", niveau: 12, objectifs: 5, sans_position: [21] }] };
      case "liste_dofus": return dofus;
      case "liste_evenements": return evenements || [];
      case "detail_dofus": return { succes_nom: "Succès du Dofus", succes_niveau: 100, succes_points: 20, donjon: { nom: "Antre du Kralamoure", niveau: 190, x: -50, y: 10 }, quetes: [quetes[101]] };
      case "archimonstres": return [{ id: 1, nom: "Bouftou le Hargneux", niveau: 8, zones: "Plaine des Bouftous" }, { id: 2, nom: "Tofu le Rapide", niveau: 12, zones: "Champs d'Astrub, Forêt d'Astrub" }];
      case "compte_indices": return [179, 3];
      case "charger_indices_jeu": return 179;
      case "resoudre_indice":
        if (/zzz/.test(a.nom)) return { nom: null, trouve: null, autres: [], connues: 0 };
        return { nom: "Théière à rayures", trouve: { x: a.x + 2, y: a.y, distance: 2 }, autres: [{ x: a.x + 5, y: a.y, distance: 5 }], connues: 2 };
      case "noms_indices": return ["Théière à rayures", "Poupée koalak"];
      case "noter_indice": return null;
      case "oublier_indice": return null;
      case "exporter_indices": return base;
      case "importer_indices": return 2;
      // Recherche rapide : une petite base qui répond comme le Rust (mêmes formes).
      case "recherche_locale": {
        const t = a.texte.trim().toLowerCase();
        const m = t.match(/^\[?\s*(-?\d+)\s*[ ,;]\s*(-?\d+)\s*\]?$/);
        if (m) return [{ genre: "carte", nom: `Carte [${m[1]},${m[2]}]`, detail: "Coordonnées tapées", x: +m[1], y: +m[2], source: "local", cle: "", zones: [] }];
        if (!t) return [];
        return dofus.filter((d) => d.nom.toLowerCase().includes(t)).slice(0, 5).map((d) => ({
          genre: "dofus", nom: d.nom, detail: `Niv. ${d.niveau} · ${d.zone}${d.donjon ? " · donjon" : ""}`, x: null, y: null,
          source: "local", cle: d.donjon ? "donjon:" + d.donjon : "", zones: [],
        }));
      }
      case "recherche_dofusdb": {
        if (window.__rechercheHorsLigne) throw "Impossible de joindre DofusDB : vérifie ta connexion internet.";
        const t = a.texte.trim().toLowerCase();
        const base = [
          { genre: "monstre", nom: "Bouftou", detail: "Plaine des Bouftous +1 zone", x: null, y: null, source: "dofusdb", cle: "zone:10", zones: [[10, "Plaine des Bouftous"], [11, "Champs d'Astrub"]] },
          { genre: "monstre", nom: "Bouftou Royal", detail: "Boss · Donjon des Bouftous", x: null, y: null, source: "dofusdb", cle: "zone:12", zones: [[12, "Donjon des Bouftous"]] },
          { genre: "donjon", nom: "Donjon des Bouftous", detail: "Niv. 20 · entrée du donjon", x: 5, y: 7, source: "dofusdb", cle: "", zones: [] },
          { genre: "pnj", nom: "Bob le Bouftou", detail: "position non fournie par DofusDB", x: null, y: null, source: "dofusdb", cle: "", zones: [] },
          { genre: "zone", nom: "Forêt des Abraknydes", detail: "Amakna · Niv. 60", x: null, y: null, source: "dofusdb", cle: "zone:20", zones: [] },
          { genre: "quete", nom: "Le Tofu perdu", detail: "Niv. 10 · ouvrir dans le guide", x: null, y: null, source: "dofusdb", cle: "", zones: [], id: 101 },
          { genre: "objet", nom: "Gelano", detail: "Niv. 60 · nom copié", x: null, y: null, source: "dofusdb", cle: "", zones: [], id: 2469 },
        ];
        return base.filter((r) => r.nom.toLowerCase().includes(t));
      }
      case "position_resultat": {
        const pos = { "zone:10": [4, -20], "zone:11": [3, -18], "zone:12": [5, 7], "zone:20": [-1, 12], "donjon:46": [-5, 14] }[a.cle];
        if (!pos) throw "Pas de carte connue pour cette zone.";
        return pos;
      }
      case "choisir_resultat": window.__copie = a.texte; return null;
      // Mini-map : petit monde de test (Astrub et ses champs, une plaine), mêmes formes que carte.rs.
      case "carte_fond": {
        if (window.__carteHorsLigne) throw "Impossible de joindre DofusDB : vérifie ta connexion internet.";
        const cartes = [];
        for (let x = -2; x <= 8; x++) for (let y = -24; y <= -14; y++) cartes.push([x, y, x < 3 ? 10 : 11]);
        for (let x = -12; x <= -6; x++) for (let y = 8; y <= 16; y++) cartes.push([x, y, 20]);
        return { format: 1, date: 1765000000, cartes, zones: { 10: ["Plaine des Bouftous", 95], 11: ["Champs d'Astrub", 95], 20: ["Forêt des Abraknydes", 0] }, regions: { 95: "Astrub", 0: "Amakna" } };
      }
      case "carte_zones": {
        const zones = {
          10: { id: 10, cartes: [[0, -20], [1, -20], [2, -20], [1, -21]], centre: [1, -20], exterieur: true },
          11: { id: 11, cartes: [[3, -18], [4, -18]], centre: [3, -18], exterieur: true },
          12: { id: 12, cartes: [[5, 7]], centre: [5, 7], exterieur: false },
          20: { id: 20, cartes: [[-8, 10], [-7, 10], [-7, 11]], centre: [-7, 10], exterieur: true },
        };
        return a.ids.filter((i) => zones[i]).map((i) => zones[i]);
      }
      // Tuiles de la vraie carte : une image de test (couleur selon le numéro) en JPEG.
      case "carte_tuile": {
        if (window.__carteHorsLigne || window.__tuilesRatees) return Promise.reject("Impossible de joindre DofusDB : vérifie ta connexion internet.");
        const c = new OffscreenCanvas(250, 250), g = c.getContext("2d");
        g.fillStyle = `hsl(${80 + (a.numero * 37) % 60}, 35%, ${a.echelle === "0.2" ? 32 : 42}%)`;
        g.fillRect(0, 0, 250, 250);
        g.strokeStyle = "rgba(0,0,0,0.25)"; g.strokeRect(0.5, 0.5, 249, 249);
        g.fillStyle = "rgba(255,255,255,0.35)"; g.font = "20px sans-serif"; g.fillText(a.echelle + "/" + a.numero, 12, 30);
        return c.convertToBlob({ type: "image/jpeg" }).then((b) => b.arrayBuffer());
      }
      case "position_actuelle": return window.__position || null;
      case "position_definir": {
        const p = { x: a.x, y: a.y, source: "manuel", perso: "Cra", date: 1, monde: config.monde_force || 1, fiable: true, confiance: 100 };
        window.__position = p; declencher("position-joueur", p); return null;
      }
      case "position_diagnostic": return { fenetre: "Cra - Crâ - 3.4 - Release", texte: "Astrub\n5,-18", coordonnees: [5, -18], zone: { nom: "Astrub", monde: 1 }, image: "C:\\position-capture.bmp" };
      case "mondes_liste": return { attribution: "Données des mondes : DofusDB (licence LPNC-IA 1.0)", mondes: [
        { id: 1, nom: "Monde des Douze", ox: 6480, oy: 4944, mw: 69.5, mh: 49.7, l: 10000, h: 9664, echelles: ["0.2", "0.4", "0.6", "0.8", "1"] },
        { id: 2, nom: "Incarnam", ox: 1800, oy: 1940, mw: 380, mh: 260, l: 4750, h: 3904, echelles: ["0.25", "0.5", "0.75", "1"] },
        { id: 13, nom: "Enutrosor", ox: 2678, oy: 1925, mw: 204, mh: 147, l: 4089, h: 2589, echelles: ["0.25", "0.5", "0.75", "1"] },
        { id: 42, nom: "La Source", ox: 1550, oy: 1450, mw: 92, mh: 65, l: 3274, h: 2126, echelles: ["0.25", "0.5", "0.75", "1"] },
      ] };
      case "position_monde": config.monde_force = a.monde; return null;
      case "position_calibrer": return [
        { largeur: 42, hauteur: 26, texte: "Astrub\n5,-18", coordonnees: [5, -18], zone: { nom: "Astrub", monde: 1 }, retenu: true },
        { largeur: 32, hauteur: 20, texte: "5,-18", coordonnees: [5, -18], zone: null, retenu: false },
        { largeur: 55, hauteur: 34, texte: "", coordonnees: null, zone: null, retenu: false },
        { largeur: 25, hauteur: 15, texte: "", coordonnees: null, zone: null, retenu: false },
      ];
      case "position_journal": return [
        { date: 1766030000, coordonnees: [5, -18], zone: "Astrub", monde: 1, confiance: 100, fiable: true, source: "ecran" },
        { date: 1766030005, coordonnees: null, zone: "", monde: 1, confiance: 0, fiable: false, source: "ecran" },
      ];
      case "position_corriger": window.__corrige = a; (window.__corrections = window.__corrections || {})[a.zone] = a.monde; return null;
      case "donnees_etat": return window.__donnees || { version: "", en_attente: "", precedente: "", derniere_verif: "", erreur: "" };
      case "donnees_verifier": window.__donnees = { version: "", en_attente: "2026-12-18-abc", precedente: "", derniere_verif: "2026-12-18 14:00", erreur: "" }; return window.__donnees;
      case "donnees_integrees": window.__donnees = { version: "", en_attente: "", precedente: "2026-12-18-abc", derniere_verif: "2026-12-18 14:00", erreur: "" }; return window.__donnees;
      case "donnees_revenir": return window.__donnees;
      case "donjons_la_source": return { donjons: [
        { id: 212, aventure: 211, nom: "Arène Vitrifiée", niveau: 200, boss: [8383, "Colère de la Protectrice"], famille: 337, entree: [14, 58], monde: 42, sous_zone: 1140 },
        { id: 220, aventure: 219, nom: "Échos Hiératiques", niveau: 200, boss: [8378, "Tiama"], famille: 336, entree: [2, 5], monde: 43, sous_zone: 1138 },
      ], quetes: [[2551, "Open Source"], [2552, "La Bellaphone endormie"], [2568, "La fureur de la protectrice"], [2569, "Un vent de liberté"], [2570, "En quête de ses racines"], [2571, "Les fleurs du mal"], [2572, "La justice est aveugle"], [2573, "La mémoire de l'eau"], [2574, "Le nouveau gardien"]],
      succes: { id: 9104, nom: "Le héraut des siècles", recompense: [34577, "Dofus de la Source"] } };
      case "bestiaire_familles": return [
        { id: 2, nom: "Bandits d'Amakna", groupe: 3, groupe_nom: "Créatures d'Amakna", monstres: [118, 119] },
        { id: 300, nom: "Ombrâmes", groupe: 50, groupe_nom: "Créatures de la Source", monstres: [5001] },
      ];
      case "bestiaire_monstres": {
        const tous = [
          { id: 118, nom: "Bandit Manchot", niveau_min: 40, niveau_max: 44, boss: false, archi: false },
          { id: 119, nom: "Chef Bandit", niveau_min: 60, niveau_max: 64, boss: true, archi: false },
          { id: 5001, nom: "Ombrâme Errante", niveau_min: 200, niveau_max: 200, boss: false, archi: false },
        ];
        if (a.texte) return tous.filter((m) => m.nom.toLowerCase().includes(a.texte.toLowerCase()));
        return a.famille === 2 ? tous.slice(0, 2) : a.famille === 300 ? tous.slice(2) : [];
      }
      case "bestiaire_monstre": return {
        id: a.id, nom: "Chef Bandit", image: "", famille: "Bandits d'Amakna", boss: true, archi: false,
        niveau_min: 60, niveau_max: 64, pv_min: 800, pv_max: 1000, pa: 8, pm: 4,
        resistances: { neutre: 10, terre: 20, feu: -5, eau: 15, air: 0 }, faiblesses: ["feu"],
        butins: [{ id: 1, nom: "Bourse du Bandit", taux_min: 20, taux_max: 30 }],
        zones: [[10, "Plaine des Bouftous"]],
      };
      case "equipe_etat": return JSON.parse(JSON.stringify(window.__equipe_etat || { actif: false, membres: [], demandes: [], fil: [], prefabriques: [] }));
      case "equipe_creer": window.__equipe_etat = { actif: true, code: "K7M2-9QXP", admin: true, accepte: true, en_attente: false, pause: false, expire: 0, limite: a.limite,
        membres: [{ id: "a", nom: a.nom, perso: a.perso, presence: "en_ligne", admin: true, moi: true, etape: null }],
        demandes: [{ id: "b", nom: "Lou", perso: "Eni" }], fil: [], prefabriques: ["J'arrive !", "Je suis prêt."] }; return JSON.parse(JSON.stringify(window.__equipe_etat));
      case "equipe_rejoindre": if (!/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(a.code)) throw "Code invalide";
        window.__equipe_etat = { actif: true, code: "", admin: false, accepte: false, en_attente: true, membres: [], demandes: [], fil: [], prefabriques: [] }; return JSON.parse(JSON.stringify(window.__equipe_etat));
      case "equipe_accepter": { const e = window.__equipe_etat; const d = e.demandes.find((x) => x.id === a.id); e.demandes = e.demandes.filter((x) => x.id !== a.id);
        if (a.oui && d) e.membres.push({ id: d.id, nom: d.nom, perso: d.perso, presence: "en_ligne", admin: false, moi: false, etape: { quete: "L'éveil du Tofu", quete_id: 1, etape: 2, etapes: 3, texte: "Voir Bob", x: 3, y: -5, monde: 1 } });
        return JSON.parse(JSON.stringify(e)); }
      case "equipe_expulser": window.__equipe_etat.membres = window.__equipe_etat.membres.filter((m) => m.id !== a.id); return JSON.parse(JSON.stringify(window.__equipe_etat));
      case "equipe_pause": window.__equipe_etat.pause = a.pause; return JSON.parse(JSON.stringify(window.__equipe_etat));
      case "equipe_perso": window.__equipe_etat.membres[0].perso = a.perso; return JSON.parse(JSON.stringify(window.__equipe_etat));
      case "equipe_regenerer": window.__equipe_etat.code = "ABCD-EFGH"; return JSON.parse(JSON.stringify(window.__equipe_etat));
      case "equipe_quitter": window.__equipe_etat = null; return { actif: false, membres: [], demandes: [], fil: [], prefabriques: [] };
      case "equipe_message": case "equipe_etape": return null;
      case "classes_liste": return [{ id: 21, nom: "Bellaphone" }, { id: 9, nom: "Crâ" }];
      case "classe_fiche": return { id: a.id, nom: a.id === 9 ? "Crâ" : "Bellaphone", description: "Classe de test.", sorts: [
        { id: 33198, nom: a.id === 9 ? "Flèche magique" : "Zéphyr", description: "Dommages Air.", niveau: 1, pa: 2, portee_min: 0, portee_max: 6, portee_modifiable: false, en_ligne: false, lancers_par_tour: 3, relance: 0, critique: 5 },
        { id: 33215, nom: "Bellaura", description: "Zone d'aura.", niveau: 10, pa: 3, portee_min: 1, portee_max: 4, portee_modifiable: true, en_ligne: true, lancers_par_tour: 0, relance: 2, critique: 0 }] };
      case "parcours_soiree": return (a.ids || []).slice().reverse().map((id, i) => ({ id, nom: "Donjon " + id, niveau: 50, entree: [i, -i], monde: 1, zaap: i ? [5, -18] : null, marche: 3, a_pied: !i }));
      case "carte_reperes": return [
        { genre: "zaap", nom: "Zaap", x: 5, y: -18, monde: 1 },
        { genre: "zaapi", nom: "Zaapi", x: 4, y: -18, monde: 1 },
        { genre: "donjon", nom: "Donjon des Tofus", x: 5, y: -16, monde: 1 },
        { genre: "passage", nom: "Passage secret des Roublards", x: 6, y: -18, monde: 1 },
        { genre: "zaap", nom: "Zaap", x: 3, y: 0, monde: 2 },
      ];
      case "presse_papier_coordonnees": return window.__pressePapier || null;
      case "position_corrections": return Object.assign({}, window.__corrections || {});
      case "position_oublier_correction": delete (window.__corrections || {})[a.zone]; return null;
      case "reglage_position_auto": config.position_auto = a.active; return null;
      case "afficher_carte": config.carte_visible = a.visible; declencher("config-maj", config); return null;
      case "fermer_recherche": case "ajuster_recherche": case "ouvrir_recherche": return null;
      case "copier": window.__copie = a.texte; return null;
      case "ouvrir_lien": case "journal": case "ouvrir_dossier_config": case "ajuster_barre": case "ajuster_vignettes":
      case "suspendre_raccourcis": case "reprendre_raccourcis": return null;
      default: return { __inconnue: cmd };
    }
  }
  window.__TAURI__ = {
    core: {
      invoke: async (cmd, args = {}) => {
        appels.push([cmd, JSON.parse(JSON.stringify(args))]);
        await new Promise((r) => setTimeout(r, 3));
        const r = repondre(cmd, args);
        if (r && r.__inconnue) { console.error("COMMANDE INCONNUE " + cmd); throw "commande inconnue " + cmd; }
        return r;
      },
    },
    event: {
      listen: async (nom, cb) => { (ecouteurs[nom] ||= []).push(cb); return () => {}; },
      emit: async (nom, payload) => declencher(nom, payload),
    },
    window: { getCurrentWindow: () => ({ startResizeDragging: async () => {}, startDragging: async () => {} }) },
  };
})
