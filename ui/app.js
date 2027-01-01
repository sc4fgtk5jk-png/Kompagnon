const { invoke: invoquer } = window.__TAURI__.core;

// Chaque appel à l'appli a 5 secondes pour répondre, sinon on le dit clairement.
function invoke(commande, args) {
  return Promise.race([
    invoquer(commande, args),
    new Promise((_, rejeter) =>
      setTimeout(() => rejeter(`L'appli ne répond pas (${commande}). Ferme-la et relance-la.`), 5000)
    ),
  ]);
}
const { listen } = window.__TAURI__.event;

let config = { persos: [], raccourci_suivant: "F2", raccourci_precedent: "F1", barre_visible: false };
let fenetres = [];
let persoActif = null;

const $ = (id) => document.getElementById(id);

function message(texte, type = "ok") {
  const m = $("message");
  m.textContent = texte;
  m.className = type;
  clearTimeout(message.minuteur);
  // Les erreurs restent affichées ; les messages normaux s'effacent au bout de 6 secondes.
  if (type !== "erreur") message.minuteur = setTimeout(() => (m.textContent = ""), 6000);
}

// Le titre d'une fenêtre Dofus commence par le nom du perso : « MonCra - Crâ - 3.x - Release ».
function nomDepuisTitre(titre) {
  return titre.split(" - ")[0].trim();
}

function fenetreDuPerso(nom) {
  const n = nom.trim().toLowerCase();
  if (!n) return null;
  return fenetres.find((f) => {
    const t = f.titre.trim().toLowerCase();
    return t === n || t.startsWith(n + " - ");
  }) || null;
}

function dejaDansLaTeam(nom) {
  return config.persos.some((p) => p.nom.trim().toLowerCase() === nom.toLowerCase());
}

function bouton(texte, titre, action, classe = "icone") {
  const b = document.createElement("button");
  b.textContent = texte;
  b.title = titre;
  b.className = classe;
  b.addEventListener("click", action);
  return b;
}

function afficherFenetres() {
  const zone = $("fenetres");
  if (!zone) return; // la liste des fenêtres est désormais fusionnée avec la team
  zone.innerHTML = "";
  if (fenetres.length === 0) {
    zone.innerHTML = '<div class="vide">Aucune fenêtre Dofus, Dofus Retro ou Wakfu détectée.</div>';
    return;
  }
  for (const f of fenetres) {
    const ligne = document.createElement("div");
    ligne.className = "ligne";
    ligne.innerHTML = `<span class="titre"></span><span class="jeu"></span>`;
    ligne.querySelector(".titre").textContent = f.titre;
    ligne.querySelector(".jeu").textContent = f.jeu;
    const nom = nomDepuisTitre(f.titre);
    if (dejaDansLaTeam(nom)) {
      const etiquette = document.createElement("span");
      etiquette.className = "etat ouvert";
      etiquette.textContent = "dans la team";
      ligne.appendChild(etiquette);
    } else {
      ligne.appendChild(
        bouton("Ajouter", `Ajouter ${nom} à la team`, () => {
          config.persos.push({ nom, raccourci: "" });
          tout_afficher();
        }, "")
      );
    }
    zone.appendChild(ligne);
  }
}

// Seuls les persos connectés sont affichés. Les réglages des autres (touche, initiative,
// « De côté ») restent enregistrés et reviennent quand ils se reconnectent.
function persosConnectes() {
  return config.persos.map((p, i) => ({ p, i })).filter(({ p }) => fenetreDuPerso(p.nom));
}

function afficherTeam() {
  const choixChef = $("chef-fin");
  const actuel = choixChef.value || config.chef_fin || "";
  choixChef.replaceChildren(new Option("Désactivé",""),...config.persos.filter(p=>p.actif!==false && p.nom).map(p=>new Option(p.nom,p.nom)));
  choixChef.value = actuel;
  const zone = $("team");
  zone.innerHTML = "";
  const visibles = persosConnectes();
  if (visibles.length === 0) {
    zone.innerHTML = '<div class="vide">Aucun perso connecté : connecte tes persos dans Dofus, ils apparaîtront ici tout seuls.</div>';
    return;
  }
  visibles.forEach(({ p }, rangVisible) => {
    const ligne = document.createElement("div");
    const enJeu = p.actif !== false;
    ligne.className = "ligne" + (persoActif && persoActif === p.nom ? " actif" : "") + (enJeu ? "" : " de-cote");

    const rang = document.createElement("span");
    rang.className = "rang";
    rang.textContent = rangVisible + 1;

    // Couleur du cadre autour de sa fenêtre Dofus (appliquée tout de suite).
    const couleur = document.createElement("input");
    couleur.type = "color";
    couleur.className = "couleur-cadre";
    couleur.title = "Couleur du cadre autour de la fenêtre de ce perso";
    couleur.value = /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#3b9cff";
    couleur.addEventListener("change", async () => {
      p.couleur = couleur.value;
      try {
        await invoke("couleur_perso", { nom: p.nom, couleur: couleur.value });
      } catch (e) {
        message(e, "erreur");
      }
    });

    const nom = document.createElement("span");
    nom.className = "titre nom-perso";
    nom.textContent = p.nom;
    nom.title = p.nom;

    // Mettre un perso de côté : sa fenêtre reste ouverte, mais l'organiseur l'ignore.
    const bascule = bouton(enJeu ? "Actif" : "De côté", enJeu ? "Cliquer pour mettre ce perso de côté (l'organiseur l'ignore)" : "Cliquer pour remettre ce perso dans le tour", async () => {
      p.actif = !enJeu;
      afficherTeam();
      await enregistrer(); // enregistré tout de suite : l'actualisation automatique ne l'efface pas
      message(p.actif ? `« ${p.nom} » est de retour dans le tour.` : `« ${p.nom} » est mis de côté.`);
    });
    bascule.className = "bascule " + (enJeu ? "oui" : "non");

    const ini = document.createElement("input");
    ini.type = "number";
    ini.min = "0";
    ini.className = "ini";
    ini.title = "Initiative du perso (visible dans ses caractéristiques)";
    ini.placeholder = "Ini";
    ini.value = p.initiative ? p.initiative : "";
    ini.addEventListener("change", () => (p.initiative = Math.max(0, parseInt(ini.value, 10) || 0)));

    const raccourci = document.createElement("input");
    raccourci.className = "raccourci";
    raccourci.readOnly = true;
    raccourci.title = "Raccourci pour aller directement sur ce perso";
    brancherCaseRaccourci(raccourci, p.raccourci, (v) => attribuer(v, (x) => (p.raccourci = x)));

    ligne.append(
      rang, couleur, nom, ini, raccourci,
      bascule,
      bouton("➜", "Passer sur ce perso", () => aller(p.nom)),
      bouton("↑", "Monter", () => deplacer(rangVisible, -1)),
      bouton("↓", "Descendre", () => deplacer(rangVisible, 1))
    );
    // Pense-bête du perso (notes.js) : bouton 📝 + ligne de note sous le perso.
    if (window.__notes) window.__notes.brancher(ligne, p.nom);
    zone.appendChild(ligne);
    if (window.__notes) { const n = window.__notes.ligneNote(p.nom); if (n) zone.appendChild(n); }
  });
}

// Une touche ne sert qu'à une chose : si elle était déjà prise ailleurs, on l'y retire.
function attribuer(valeur, appliquer) {
  if (valeur) {
    const libres = [];
    if (config.raccourci_suivant === valeur) { config.raccourci_suivant = ""; libres.push("perso suivant"); }
    if (config.raccourci_precedent === valeur) { config.raccourci_precedent = ""; libres.push("perso précédent"); }
    if (config.raccourci_recherche === valeur) { config.raccourci_recherche = ""; libres.push("recherche rapide"); }
    if (config.raccourci_objectif === valeur) { config.raccourci_objectif = ""; libres.push("objectif fait"); }
    if (config.raccourci_overlay === valeur) { config.raccourci_overlay = ""; libres.push("cacher l'overlay"); }
    if (config.raccourci_clic_travers === valeur) { config.raccourci_clic_travers = ""; libres.push("clic à travers"); }
    for (const p of config.persos) {
      if (p.raccourci === valeur) { p.raccourci = ""; libres.push(p.nom); }
    }
    if (libres.length) message(`Touche retirée de : ${libres.join(", ")}. Pense à enregistrer.`);
  }
  appliquer(valeur);
  for (const [id, cle] of [["r-suivant", "raccourci_suivant"], ["r-precedent", "raccourci_precedent"], ["r-recherche", "raccourci_recherche"], ["r-objectif", "raccourci_objectif"], ["r-overlay", "raccourci_overlay"], ["r-clic-travers", "raccourci_clic_travers"]]) {
    if (!$(id)) continue;
    $(id).dataset.valeur = config[cle] || "";
    if (document.activeElement !== $(id)) $(id).value = afficherRaccourci(config[cle]) || "—";
  }
  afficherTeam();
}

function deplacer(rangVisible, pas) {
  // On échange avec le perso connecté voisin (les déconnectés gardent leur place).
  const visibles = persosConnectes();
  const autre = rangVisible + pas;
  if (autre < 0 || autre >= visibles.length) return;
  const a = visibles[rangVisible].i, b = visibles[autre].i;
  [config.persos[a], config.persos[b]] = [config.persos[b], config.persos[a]];
  tout_afficher();
  enregistrer(); // nouvel ordre enregistré tout de suite
}

let listeAffichee;
function tout_afficher() {
  afficherFenetres();
  afficherTeam();
  listeAffichee = JSON.stringify(fenetres);
}

// Les nouveaux persos sont ajoutés par l'appli : on récupère sa team à jour
// (en gardant les réglages enregistrés, comme « De côté »).
async function reprendreTeam() {
  const c = await invoke("lire_config");
  const empreinte = (liste) => JSON.stringify(liste.map((p) => [p.nom, p.actif !== false]));
  if (empreinte(c.persos) !== empreinte(config.persos)) {
    // On garde les modifications pas encore enregistrées des persos déjà affichés.
    config.persos = c.persos.map((p) => config.persos.find((q) => q.nom === p.nom && (q.actif !== false) === (p.actif !== false)) || p);
    return true;
  }
  return false;
}

async function actualiser(avecMessage = false) {
  try {
    fenetres = await invoke("lister_fenetres");
    await reprendreTeam();
    persoActif = await invoke("perso_devant");
    tout_afficher();
    if (avecMessage) {
      const n = fenetres.length;
      message(n === 0 ? "Aucune fenêtre de jeu trouvée : tes persos sont-ils connectés ?" : `${n} fenêtre${n > 1 ? "s" : ""} de jeu trouvée${n > 1 ? "s" : ""}.`);
    }
  } catch (e) {
    message(e, "erreur");
  }
}

async function aller(nom) {
  try {
    await invoke("aller_a", { nom });
  } catch (e) {
    message(e, "erreur");
  }
}

// Range la team selon l'ordre de jeu appris pendant le dernier combat.
async function classerSelonCombat() {
  try {
    const retour = await invoke("classer_selon_combat");
    await actualiser();
    message(retour);
  } catch (e) {
    message(e, "erreur");
  }
}

// Plus forte initiative en premier ; à égalité, l'ordre actuel est gardé.
async function rangerParInitiative() {
  if (!config.persos.some((p) => p.initiative > 0)) {
    message("Tape d'abord l'initiative de chaque perso.", "erreur");
    return;
  }
  config.persos.sort((a, b) => (b.initiative || 0) - (a.initiative || 0));
  await enregistrer();
}

async function enregistrer() {
  config.barre_visible = $("barre").checked;
  config.guide_visible = $("guide-visible").checked;
  config.pl_visible = $("pl-visible").checked;
  config.chasse_visible = $("chasse-visible").checked;
  config.carte_visible = $("carte-visible").checked;
  config.overlays_par_perso = $("overlays-par-perso").checked;
  if ($("suivi-perso")) config.suivi_perso = $("suivi-perso").value;
  config.vignettes_visible = $("vignettes-visible").checked;
  config.focus_auto = $("focus-auto").checked;
  config.chef_fin = $("chef-fin").value;
  config.ordre_auto = $("ordre-auto").checked;
  config.cadres_visibles = $("cadres").checked;
  config.nom_cadres = $("nom-cadres").value;
  config.opacite_barre = parseInt($("opacite").value, 10) || 100;
  config.persos = config.persos.filter((p) => p.nom.trim() !== "");
  try {
    await invoke("enregistrer_config", { config });
    message("Enregistré : les raccourcis sont actifs.");
    tout_afficher();
    return true;
  } catch (e) {
    message(e, "erreur");
    return false;
  }
}

function brancherBoutons() {
  $("actualiser").addEventListener("click", () => actualiser(true));
  $("enregistrer").addEventListener("click", enregistrer);
  $("ranger-ini").addEventListener("click", rangerParInitiative);
  if ($("classer-combat")) $("classer-combat").addEventListener("click", classerSelonCombat);
  if ($("ajouter-vide")) $("ajouter-vide").addEventListener("click", () => {
    config.persos.push({ nom: "", raccourci: "", initiative: 0 });
    tout_afficher();
    const champs = document.querySelectorAll("#team input[type=text]");
    if (champs.length) champs[champs.length - 1].focus();
    message("Tape le nom du perso, exactement comme dans le jeu, puis enregistre.");
  });
  $("opacite").addEventListener("input", () => {
    $("opacite-valeur").textContent = $("opacite").value + " %";
    window.__TAURI__.event.emit("apercu-opacite", parseInt($("opacite").value, 10)).catch(() => {});
  });
  // Taille des fenêtres en jeu : appliquée tout de suite, gardée sur ce PC.
  if ($("taille-jeu")) {
    let t = "1";
    try { t = localStorage.getItem("taille-jeu") || "1"; } catch (_) {}
    if (![...$("taille-jeu").options].some((o) => o.value === t)) t = "1";
    $("taille-jeu").value = t;
    $("taille-jeu").addEventListener("change", () => {
      const v = $("taille-jeu").value;
      try { localStorage.setItem("taille-jeu", v); } catch (_) {}
      try { window.__TAURI__.event.emit("taille-jeu", parseFloat(v)).catch(() => {}); } catch (_) {}
      message("Taille des fenêtres en jeu : " + $("taille-jeu").selectedOptions[0].textContent + ".", "ok");
    });
  }
}

function etat(texte, ok) {
  const e = $("etat-appli");
  e.textContent = texte;
  e.className = "etat-appli " + (ok ? "ok" : "erreur");
}

async function afficherAlertesSauvegarde() {
  const alertes = await invoke("alertes_sauvegarde");
  if (!alertes.length) return;
  let zone = $("alerte-sauvegarde");
  if (!zone) {
    zone = document.createElement("aside");
    zone.id = "alerte-sauvegarde";
    zone.setAttribute("role", "alert");
    const fermer = document.createElement("button");
    fermer.type = "button";
    fermer.textContent = "Fermer";
    fermer.onclick = () => zone.remove();
    zone.append(fermer);
    document.body.append(zone);
  }
  for (const texte of alertes) {
    if ([...zone.querySelectorAll("p")].some(p => p.textContent === texte)) continue;
    const ligne = document.createElement("p");
    ligne.textContent = texte;
    zone.append(ligne);
  }
}

async function demarrer() {
  brancherBoutons();
  const verifierSauvegardes = () => afficherAlertesSauvegarde().catch(e => message(String(e), "erreur"));
  listen("alerte-sauvegarde", verifierSauvegardes).then(verifierSauvegardes).catch(e => message(String(e), "erreur"));
  // Par sécurité, on réessaie quelques fois si l'appli n'est pas encore tout à fait prête.
  let derniereErreur = null;
  // Jusqu'à ~20 s : au démarrage de Windows, l'appli peut mettre du temps à être prête.
  for (let essai = 0; essai < 40; essai++) {
    try {
      config = await invoke("lire_config");
      derniereErreur = null;
      break;
    } catch (e) {
      derniereErreur = e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (derniereErreur) {
    etat("● Problème", false);
    message(derniereErreur, "erreur");
  } else {
    etat("● Prêt", true);
  }
  $("barre").checked = config.barre_visible;
  $("guide-visible").checked = !!config.guide_visible;
  $("chasse-visible").checked = !!config.chasse_visible;
  $("overlays-par-perso").checked = config.overlays_par_perso !== false;
  if ($("suivi-perso")) {
    $("suivi-perso").value = config.suivi_perso || "auto";
    $("suivi-perso").addEventListener("change", () => enregistrer());
  }
  $("overlays-par-perso").addEventListener("change", async () => {
    await enregistrer();
    message($("overlays-par-perso").checked
      ? "Guide et chasse : chaque perso a les siens. Sur un autre perso, l'overlay est libre."
      : "Guide et chasse : les mêmes pour toute la team.");
  });
  $("vignettes-visible").checked = !!config.vignettes_visible;
  $("chasse-visible").addEventListener("change", () =>
    invoke("afficher_chasse", { visible: $("chasse-visible").checked }).catch((e) => message(e, "erreur"))
  );
  $("carte-visible").checked = !!config.carte_visible;
  $("carte-visible").addEventListener("change", () =>
    invoke("afficher_carte", { visible: $("carte-visible").checked }).catch((e) => message(e, "erreur"))
  );
  $("pl-visible").checked = !!config.pl_visible;
  $("pl-visible").addEventListener("change", () =>
    invoke("afficher_pl", { visible: $("pl-visible").checked }).catch((e) => message(e, "erreur"))
  );
  // Cocher / décocher le guide l'affiche tout de suite.
  $("guide-visible").addEventListener("change", () =>
    invoke("afficher_guide", { visible: $("guide-visible").checked }).catch((e) => message(e, "erreur"))
  );
  $("focus-auto").checked = config.focus_auto !== false;
  $("chef-fin").addEventListener("change", enregistrer);
  $("chef-fin").value = config.chef_fin || "";
  $("ordre-auto").checked = config.ordre_auto !== false;
  // Cadres de couleur : cocher / décocher ou changer la place du nom s'applique tout de suite.
  $("cadres").checked = config.cadres_visibles !== false;
  $("nom-cadres").value = config.nom_cadres || "haut";
  $("nom-cadres").disabled = !$("cadres").checked;
  const reglerCadres = () => {
    $("nom-cadres").disabled = !$("cadres").checked;
    config.cadres_visibles = $("cadres").checked;
    config.nom_cadres = $("nom-cadres").value;
    invoke("reglage_cadres", { visibles: $("cadres").checked, position: $("nom-cadres").value }).catch((e) => message(e, "erreur"));
  };
  $("cadres").addEventListener("change", reglerCadres);
  $("nom-cadres").addEventListener("change", reglerCadres);
  $("annonce-tour").checked = !!config.annonce_tour;
  $("annonce-tour").addEventListener("change", async () => {
    const active = $("annonce-tour").checked;
    config.annonce_tour = active;
    try {
      await invoke("reglage_annonce_tour", { active });
      message(active ? "Annonce du tour activée : « Tour de … » au début du tour de chaque perso." : "Annonce du tour coupée.");
      if (active) { prechargerAnnonces(); essayerAnnonce(); }
    } catch (e) { message(e, "erreur"); }
  });
  $("essai-annonce").addEventListener("click", essayerAnnonce);
  brancherFermeture();
  brancherMajAuto();
  $("opacite").value = config.opacite_barre || 100;
  $("opacite-valeur").textContent = $("opacite").value + " %";
  brancherCaseRaccourci($("r-suivant"), config.raccourci_suivant, (v) => attribuer(v, (x) => (config.raccourci_suivant = x)));
  brancherCaseRaccourci($("r-precedent"), config.raccourci_precedent, (v) => attribuer(v, (x) => (config.raccourci_precedent = x)));
  brancherCaseRaccourci($("r-recherche"), config.raccourci_recherche, (v) => attribuer(v, (x) => (config.raccourci_recherche = x)));
  brancherCaseRaccourci($("r-objectif"), config.raccourci_objectif, (v) => attribuer(v, (x) => (config.raccourci_objectif = x)));
  if ($("r-overlay")) brancherCaseRaccourci($("r-overlay"), config.raccourci_overlay, (v) => attribuer(v, (x) => (config.raccourci_overlay = x)));
  $("ouvrir-recherche").addEventListener("click", () => invoke("ouvrir_recherche").catch((e) => message(e, "erreur")));
  tout_afficher();

  try {
    await listen("perso-actif", (e) => { persoActif = e.payload; afficherTeam(); });
    // Début du tour d'un perso qui n'est pas devant (réglage « Tour de [perso] »).
    await listen("temps-chef", e => { $("temps-chef").textContent=String(e.payload || ""); });
    await listen("etat-switch", e => { $("etat-switch").textContent=String(e.payload); });
    await listen("etat-chef", e => { $("etat-chef").textContent=String(e.payload); });
    await listen("annonce-tour", (e) => direAnnonce(String(e.payload || "")));
    await listen("erreur", (e) => message(e.payload, "erreur"));
    // Clic sur ✕ : Réduire près de l'horloge ou Quitter ?
    await listen("demander-fermeture", () => demanderFermeture());
    // Une nouvelle version a été trouvée en tâche de fond (vérification au démarrage, puis toutes les 6 h).
    await listen("maj-disponible", () => verifierMaj());
    // L'ordre du combat a été appris : la team est rangée dans le bon ordre.
    await listen("config-maj", (e) => {
      const avant = config.persos.map((p) => p.nom).join();
      config.persos = e.payload.persos;
    config.barre_compacte = e.payload.barre_compacte;
    config.barre_verticale = e.payload.barre_verticale;
    config.guide_visible = e.payload.guide_visible;
    config.opacite_guide = e.payload.opacite_guide;
    $("guide-visible").checked = !!config.guide_visible;
    config.pl_visible = e.payload.pl_visible;
    $("pl-visible").checked = !!config.pl_visible;
    config.chasse_visible = e.payload.chasse_visible;
    $("chasse-visible").checked = !!config.chasse_visible;
    if (e.payload.carte_visible !== undefined) {
      config.carte_visible = e.payload.carte_visible;
      $("carte-visible").checked = !!config.carte_visible;
    }
    config.overlays_par_perso = e.payload.overlays_par_perso;
    config.guide_persos = e.payload.guide_persos;
    config.chasse_persos = e.payload.chasse_persos;
    $("overlays-par-perso").checked = config.overlays_par_perso !== false;
    config.barre_visible = e.payload.barre_visible;
    $("barre").checked = !!config.barre_visible;
    if (e.payload.cadres_visibles !== undefined) {
      config.cadres_visibles = e.payload.cadres_visibles;
      config.nom_cadres = e.payload.nom_cadres;
      $("cadres").checked = config.cadres_visibles !== false;
      $("nom-cadres").value = config.nom_cadres || "haut";
      $("nom-cadres").disabled = !$("cadres").checked;
    }
    if (e.payload.voix_nom !== undefined) config.voix_nom = e.payload.voix_nom;
    if (e.payload.fermeture) { config.fermeture = e.payload.fermeture; $("fermeture").value = config.fermeture; }
    config.annonce_tour = !!e.payload.annonce_tour;
    $("annonce-tour").checked = config.annonce_tour;
    config.vignettes_visible = e.payload.vignettes_visible;
    config.vignettes_verticale = e.payload.vignettes_verticale;
    config.vignettes_taille = e.payload.vignettes_taille;
    config.vignettes_cacher_actif = e.payload.vignettes_cacher_actif;
    $("vignettes-visible").checked = !!config.vignettes_visible;
      if (config.persos.map((p) => p.nom).join() !== avant) message("Team rangée dans l'ordre du combat.");
      afficherTeam();
    });
  } catch (e) {
    message(e, "erreur");
  }

  const bQuoi = $("quoi-de-neuf");
  if (bQuoi) bQuoi.addEventListener("click", afficherQuoiDeNeuf);
  pointNeuf();
  const bRappel = $("maj-rappel");
  if (bRappel) bRappel.addEventListener("click", () => { if (majProposee) bandeauMaj(majProposee); });
  const bDossier = $("ouvrir-dossier");
  if (bDossier) bDossier.addEventListener("click", () => invoke("ouvrir_dossier_config").catch((e) => message(e, "erreur")));

  await actualiser();
  if (!derniereErreur) {
    document.body.dataset.setupReady="1";
    document.dispatchEvent(new Event("setup-ready"));
  }
  if (config.annonce_tour) prechargerAnnonces();
  chargerAlmanax();
  vientDEtreMisAJour = await annoncerMiseAJour();
  verifierMaj();
  // Si l'appli reste ouverte après minuit, l'almanax du jour se met à jour tout seul.
  let jourCourant = dateLocale(0);
  setInterval(() => {
    const maintenant = dateLocale(0);
    if (maintenant !== jourCourant) {
      jourCourant = maintenant;
      if (almaJour !== "semaine") almaJour = 0;
      chargerAlmanax();
    }
  }, 60000);
  // Garde la liste à jour quand des comptes se connectent ou se déconnectent.
  setInterval(async () => {
    try {
      fenetres = await invoke("lister_fenetres");
      if (!document.activeElement || document.activeElement.tagName !== "INPUT") {
        if (await reprendreTeam() || listeAffichee !== JSON.stringify(fenetres)) tout_afficher();
      }
    } catch (_) {}
  }, 3000);
}

// ---------- Annonce parlée du tour ----------
// En combat, Kompagnon dit « Tour de Cra » quand un perso qui n'est pas devant doit jouer.
// Même voix que la narration du guide (voix_nom) : voix naturelle demandée au service de
// Microsoft, sinon voix Windows. Rien n'est lu ni envoyé au jeu.
const VOIX_ANNONCE_DEFAUT = "fr-CH-ArianeNeural";
let sonAnnonce = null;
let numeroAnnonce = 0;

// voix_nom : "" = Ariane naturelle, "naturelle:<id>" = autre voix naturelle, sinon voix Windows.
function voixAnnonce() {
  let n = (config.voix_nom || "").trim();
  if (/Online \(Natural\)/i.test(n)) n = "";   // ancien réglage (v0.36/0.37)
  if (!n) return { naturelle: VOIX_ANNONCE_DEFAUT };
  if (n.startsWith("naturelle:")) return { naturelle: n.slice("naturelle:".length) || VOIX_ANNONCE_DEFAUT };
  return { windows: n };
}

function direAvecWindows(texte, nomVoix) {
  const s = window.speechSynthesis;
  if (!s || typeof SpeechSynthesisUtterance === "undefined") return;
  const u = new SpeechSynthesisUtterance(texte);
  const voix = s.getVoices();
  const v = (nomVoix && voix.find((x) => x.name === nomVoix)) || voix.find((x) => /^fr/i.test(x.lang));
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "fr-FR";
  u.rate = 1.1;
  s.cancel();
  s.speak(u);
}

function mp3Annonce(texte, voix) {
  // La première fois, le service peut mettre quelques secondes ; ensuite c'est en cache.
  return Promise.race([
    invoquer("lire_voix_naturelle", { texte, voix }),
    new Promise((_, rejeter) => setTimeout(() => rejeter("délai dépassé"), 6000)),
  ]);
}

// ---------- Case « mise à jour automatique au lancement » ----------

// Filet de sécurité : revenir à la version d'avant, ouvrir les sauvegardes de réglages.
async function brancherFiletMaj() {
  const zone = $("maj-precedente"), bouton = $("maj-revenir");
  if (!zone || !bouton) return;
  $("maj-sauvegardes").addEventListener("click", () => invoke("ouvrir_sauvegardes").catch((e) => message(e, "erreur")));
  let version = null;
  try { version = await invoke("version_precedente"); } catch (_) {}
  zone.hidden = !version;
  if (!version) return;
  $("maj-precedente-version").textContent = version;
  let confirmer = 0;
  bouton.addEventListener("click", async () => {
    if (!confirmer) {
      bouton.textContent = "Sûr ? Clique encore pour revenir à la " + version;
      confirmer = setTimeout(() => { confirmer = 0; bouton.textContent = "↩ Revenir à cette version"; }, 5000);
      return;
    }
    clearTimeout(confirmer);
    bouton.disabled = true;
    bouton.textContent = "Retour à la " + version + "…";
    try {
      await invoke("revenir_version_precedente");
      message("Version " + version + " remise : Kompagnon redémarre…");
    } catch (e) {
      message(e, "erreur");
      bouton.disabled = false;
      confirmer = 0;
      bouton.textContent = "↩ Revenir à cette version";
    }
  });
}

function brancherMajAuto() {
  brancherFiletMaj();
  $("maj-auto").checked = config.maj_auto !== false;
  $("maj-auto").addEventListener("change", async () => {
    const active = $("maj-auto").checked;
    config.maj_auto = active;
    try {
      await invoke("reglage_maj_auto", { active });
      message(active ? "Mises à jour automatiques au lancement : activées." : "Mises à jour automatiques coupées : un bandeau te les proposera.");
    } catch (e) {
      message(e, "erreur");
    }
  });
}

// ---------- Bouton ✕ : pop-up « Réduire / Quitter » ----------

function brancherFermeture() {
  $("fermeture").value = config.fermeture || "demander";
  $("fermeture").addEventListener("change", async () => {
    const choix = $("fermeture").value;
    config.fermeture = choix;
    try {
      await invoke("reglage_fermeture", { choix });
      message(choix === "demander" ? "Kompagnon te demandera quoi faire quand tu cliques sur ✕."
        : choix === "reduire" ? "✕ rangera Kompagnon près de l'horloge." : "✕ quittera Kompagnon.");
    } catch (e) { message(e, "erreur"); }
  });
  $("fermeture-reduire").addEventListener("click", () => choisirFermeture("reduire"));
  $("fermeture-quitter").addEventListener("click", () => choisirFermeture("quitter"));
  // Clic à côté ou Échap : on annule, la fenêtre reste ouverte.
  $("fermeture-fond").addEventListener("click", (e) => { if (e.target === $("fermeture-fond")) cacherFermeture(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("fermeture-fond").hidden) { e.preventDefault(); cacherFermeture(); }
  }, true);
}

function demanderFermeture() {
  $("fermeture-retenir").checked = false;
  $("fermeture-fond").hidden = false;
  $("fermeture-reduire").focus();
}

function cacherFermeture() {
  $("fermeture-fond").hidden = true;
}

async function choisirFermeture(choix) {
  const retenir = $("fermeture-retenir").checked;
  cacherFermeture();
  if (retenir) { config.fermeture = choix; $("fermeture").value = choix; }
  try {
    await invoke("choix_fermeture", { choix, retenir });
  } catch (e) { message(e, "erreur"); }
}

// tardif = true : dire le message même si la voix naturelle a mis du temps (alertes du gardien,
// rappel de pause) ; pour « Tour de … », une annonce en retard ne servirait plus.
async function direAnnonce(texte, tardif = false) {
  if (!texte) return;
  const numero = ++numeroAnnonce;
  const debut = Date.now();
  if (sonAnnonce) { try { sonAnnonce.pause(); } catch (_) {} sonAnnonce = null; }
  const v = voixAnnonce();
  if (v.naturelle) {
    try {
      const mp3 = await mp3Annonce(texte, v.naturelle);
      if (numero !== numeroAnnonce) return;            // un autre tour a commencé entre-temps
      if (!tardif && Date.now() - debut > 4000) return; // trop tard : l'annonce ne servirait plus
      const son = new Audio("data:audio/mpeg;base64," + mp3);
      sonAnnonce = son;
      await son.play();
      return;
    } catch (e) {
      if (numero !== numeroAnnonce) return;
      try { window.__TAURI__.core.invoke("journal", { texte: "Annonce du tour : voix naturelle indisponible (" + e + "), voix Windows." }); } catch (_) {}
    }
  }
  direAvecWindows(texte, v.windows);
}

// Prépare « Tour de … » pour chaque perso : au combat, l'annonce part sans attendre.
async function prechargerAnnonces() {
  const v = voixAnnonce();
  if (!v.naturelle) return;
  for (const p of config.persos.filter((p) => p.actif !== false && p.nom.trim())) {
    try { await mp3Annonce("Tour de " + p.nom.trim(), v.naturelle); } catch (_) { return; }
  }
}

function essayerAnnonce() {
  const p = config.persos.find((p) => p.actif !== false && p.nom.trim());
  direAnnonce("Tour de " + (p ? p.nom.trim() : "Kompagnon"));
}

// Nouveautés récentes, affichées par le bouton « Quoi de neuf ».
const QUOI_DE_NEUF = [
  ["1.0.0", gameText.en ? ["First stable 1.0 release. A four-character fight in Astrub confirmed automatic window switching, turn order learning and the return to the selected leader after victory."] : ["Première version stable 1.0. Un combat à quatre à Astrub a confirmé le changement automatique de fenêtre, l’apprentissage de l’ordre des tours et le retour au chef choisi après la victoire."]],
  ["0.99.0", gameText.en ? ["Candidate for 1.0. Automated checks now cross-check achievement translations, quests and dungeon links. Group guidance remains available for 13 objectives awaiting individual confirmation. Real combat and mixed-DPI checks are pending."] : ["Candidate pour la 1.0. Contrôle croisé des succès, traductions, quêtes et liens de donjons. Guidage collectif conservé pour 13 objectifs à confirmer individuellement. Essais en combat et entre écrans à échelles différentes en attente."]],
  ["0.90.0", gameText.en ? ["Hidden quest panels pause periodic progress reads and refresh when reopened. Profile imports reject duplicate destinations. Added tests for recovery and overlay visibility."] : ["Les rubriques de quêtes masquées suspendent les lectures périodiques et se rafraîchissent à la réouverture. Import de profils protégé contre les doublons. Tests de récupération et de visibilité des overlays renforcés."]],
  ["0.82.0", gameText.en ? ["Team → Roster → Team setup. Review your characters, leader and combat preferences in three steps."] : ["Équipe → Effectif → Assistant. Vérifie tes personnages, ton chef et tes préférences de combat en trois étapes."]],
  ["0.81.0", gameText.en ? ["Clearer navigation, more compact timers and farming, and side-by-side calculators on wide screens."] : ["Navigation plus lisible, minuteurs et farm plus compacts, calculateurs côte à côte sur grand écran."]],
  ["0.80.0", gameText.en ? ["Search achievements in English or French. Explore objectives and monster families in English."] : ["Recherche de succès bilingue, objectifs et familles du bestiaire en anglais."]],
  ["0.79.3", gameText.en ? ["Search quests in English. Read translated objectives, NPC dialogue and route messages."] : ["Le guide anglais utilise les titres, étapes, objectifs et dialogues disponibles dans DofusDB."]],
  ["0.79.2", gameText.en ? ["English controls in the quest guide, leveling log, hunts, map, quick search, previews and timer alerts."] : ["Commandes et infobulles en anglais dans les fenêtres en jeu. Le changement de langue conserve les formulaires ouverts."]],
  ["0.79.1", gameText.en ? ["An Eternal Harvest · Choose a soul stone by the highest monster level."] : ["L’éternelle moisson · Choisis la pierre selon le niveau maximal du groupe. Les âmes capturées ne sont plus suggérées comme butin."]],
  ["0.79.0", gameText.en ? ["English equipment search, stats, sets, ingredients and Almanax."] : ["Recherche en anglais, statistiques, panoplies, ingrédients et Almanax traduits."]],
  ["0.78.0", ["Outils → Comparateur · Compose deux équipements et compare les stats, résistances et bonus de panoplie.","Copie A dans B puis remplace un objet. Active Écarts seuls pour voir son impact."]],
  ["0.77.0", ["Double affichage · Clique sur + Carte dans Quêtes, Donjons ou Outils. La carte se place à droite dès 1 200 px, au-dessus sinon.","Quêtes → Suivi · Choisis ton personnage. Les coordonnées uniques centrent la carte sans modifier ta progression. Actualiser relit le guide."]],
  ["0.76.0", ["Panier commun par profil métier. Regroupe les ingrédients, butins, clés et offrandes. Le stock est déduit une seule fois.","Almanax → 7 jours. Sélectionne tes jours et prépare les quantités pour 1 à 8 personnages.","Icônes des objets et portraits des boss dans les fiches et les listes."]],
  ["0.75.0", ["HUD Escouade · En mode normal horizontal, la rangée des personnages reste fixe. Le point vert indique la fenêtre active et la couronne le chef choisi.","Éclaireur · Recherche un donjon ou une quête par son nom. Consulte les stratégies, les quêtes liées et le suivi local de tes personnages."]],
  ["0.74.0", ["La barre distingue les personnages aux initiales proches. La couronne repère le chef et la couleur pleine indique la fenêtre active.","Le nouveau ZIP portable contient Tizécaille.exe. Depuis la 0.73.0 ou une version antérieure, lance le nouvel exécutable et adapte ton raccourci."]],
  ["0.73.0", ["Outils → Atelier des métiers. Explore les recettes et ressources du métier sélectionné, tous niveaux confondus.","Sélectionne un ingrédient pour retrouver ses recettes. Consulte les quantités manquantes pour ton lot selon le stock enregistré."]],
  ["0.72.0", ["Réglages → Affichage. Choisis Œuf infernal, Lagon, Braise ou Glacier et personnalise la couleur d’accent.","Trois densités pour la fenêtre principale. Les fenêtres en jeu peuvent reprendre les couleurs sans changer de taille."]],
  ["0.71.0", [
    "Outils → Bilan. Note tes gains, tes dépenses et la durée de tes sessions pour comparer leur rentabilité par heure.",
    "Filtre par période, activité, personnage ou équipe. Le bilan reste local et fait partie de la sauvegarde du profil."
  ]],
  ["0.70.0", [
    "Quêtes → Succès. Recherche par nom, catégorie, quête ou donjon. Les coches et le total de points sont propres à chaque personnage.",
    "Consulte les étapes des quêtes liées sans changer le guide. Depuis un donjon, utilise Suivre ce succès pour retrouver sa fiche."
  ]],
  ["0.69.0", [
    "Équipe → Mes équipes. Sauvegarde plusieurs compositions et active celle de ton choix hors combat. Les autres personnages sont mis de côté.",
    "Le chef reste manuel. Une composition sans le chef configuré est bloquée. Les équipes sont incluses dans l’export du profil."
  ]],
  ["0.68.1", [
    "L’œuf infernal porte le T de Tizécaille. Retrouve-le dans Windows, la barre flottante et les fenêtres en jeu."
  ]],
  ["0.68.0", [
    "Métiers : regroupe les recettes de plusieurs paliers et copie les achats après déduction du stock.",
    "Carnet PL : combats restants des présents, durée estimée et bilan à copier. Bestiaire : filtre les butins par nom."
  ]],
  ["0.67.0", [
    "Donjons et bestiaire : portraits depuis DofusDB. Sans réseau, les textes et les illustrations locales restent utilisables sur les fiches disponibles.",
    "Quêtes liées : choisis ton personnage pour consulter les objectifs du guide et actualise après une modification.",
    "Barre flottante : nouveaux pictogrammes, chef couronné et personnage actif souligné."
  ]],
  ["0.66.0", [
    "Kompagnon devient Tizécaille. Le fichier Kompagnon.exe et tes réglages restent au même endroit.",
    "Donjons : galerie illustrée, recherche par boss de La Source, faiblesses en tête de fiche et raccourcis vers les sections disponibles."
  ]],
  ["0.65.0", [
    "Quêtes → Parcours de quêtes. Renseigne le niveau de chaque personnage (200 pour un Oméga). Le parcours vérifie les prérequis connus et respecte les étapes non cochées.",
    "Accès à vérifier regroupe les conditions manquantes. Si tu as déjà accepté la quête en jeu, confirme-le sans modifier ta progression."
  ]],
  ["0.64.2", [
    "Les vignettes se réduisent si le panneau dépasse la zone de travail. La taille choisie reste mémorisée.",
    "Le calcul tient compte du zoom au survol et de la disposition horizontale ou verticale."
  ]],
  ["0.64.1", [
    "Réglages → Aide → Dépannage. Retrouve les dernières mises à jour, les sauvegardes, le mode sûr et les données de jeu dans un résumé local.",
    "Relis le résumé avant de le copier. Les noms, journaux et messages d’erreur détaillés restent sur ton PC."
  ]],
  ["0.64.0", [
    "Accueil → Personnaliser. Choisis un à quatre favoris et retrouve tes trois dernières rubriques.",
    "Ouvre ton parcours depuis l’accueil. Les raccourcis d’origine restent disponibles avec Par défaut puis Appliquer."
  ]],
  ["0.63.0", [
    "Réglages → Mises à jour → Transférer mon profil. Exporte ton profil dans Téléchargements et retrouve tes parcours et outils sur un autre PC.",
    "Vérifie les personnages avant de remplacer les données. Une copie de secours est créée avant la restauration."
  ]],
  ["0.62.1", [
    "Guide → Parcours. Choisis le tri par zone ou par proximité pour chaque personnage.",
    "Retrouve les indications d’entrée et les choix à préciser pour les temples, camps et milices."
  ]],
  ["0.62.0", [
    "Guide de quêtes → Parcours. Regroupe les prochaines cibles de plusieurs quêtes par personnage et retrouve les arrêts numérotés sur la carte.",
    "La tournée de l’équipe sépare désormais les mondes."
  ]],
  ["0.61.27", [
    "82 objectifs guidés, dont 13 couverts par quatre parcours communs."
  ]],
  ["0.61.26", [
    "90 objectifs documentés et 7 parcours à cocher par personnage."
  ]],
  ["0.61.25", [
    "25 objectifs documentés et trois parcours à cocher par personnage."
  ]],
  ["0.61.24", [
    "39 objectifs documentés et trois parcours à cocher par personnage."
  ]],
  ["0.61.23", [
    "42 objectifs documentés et deux parcours à cocher par personnage."
  ]],
  ["0.61.22", [
    "39 objectifs documentés et dix parcours à cocher par personnage."
  ]],
  ["0.61.21", [
    "Carnet PL et atelier des métiers repensés, améliorations du farm, des minuteurs, des calculs et de la forgemagie."
  ]],
  ["0.61.20", [
    "31 objectifs documentés et cinq parcours à cocher, dont la piste des baies."
  ]],
  ["0.61.19", [
    "29 objectifs documentés et cinq parcours à cocher par personnage à Pandala."
  ]],
  ["0.61.18", [
    "19 objectifs documentés et suivi par personnage des fleurs et des espions de Guerre."
  ]],
  ["0.61.17", [
    "62 objectifs documentés, dont 49 avec des repères. Suivi par personnage pour trois nouveaux parcours."
  ]],
  ["0.61.16", [
    "Quêtes par zone plus fiables, liens directs pour 280 quêtes et 51 objectifs documentés. Trois parcours communs à cocher par personnage."
  ]],
  ["0.61.15", [
    "Mémoire allégée pour les fenêtres masquées et libération des images de carte après 30 secondes hors écran."
  ]],
  ["0.61.14", [
    "Journal allégé pour les lectures de position répétées. Les erreurs restent consignées immédiatement."
  ]],
  ["0.61.13", [
    "Carte plus légère au repos, repères fixes et suggestions sans clignotement.",
    "Moins de rafraîchissements inutiles de la barre et de la liste des personnages."
  ]],
  ["0.61.12", [
    "Sauvegardes locales protégées contre les écritures simultanées.",
    "Une copie de secours et une alerte en cas de récupération ou d’échec."
  ]],
  ["0.61.11", [
    "37 objectifs guidés et cinq parcours à cocher, de Pandala au Royaume Corrompu."
  ]],
  ["0.61.10", [
    "26 objectifs guidés et deux parcours à cocher dans les Royaumes d’encre et de papier."
  ]],
  ["0.61.9", [
    "18 objectifs guidés, dont deux parcours à cocher à Srambad et Plantala et les variantes de la chasse à Osavora."
  ]],
  ["0.61.8", [
    "Six étapes guidées à Srambad, sur Frigost et chez Otomaï, avec les variantes de classe de La seinoise."
  ]],
  ["0.61.7", [
    "Vulkania · Ça manque de sel ! Accès à l’îlot Sans Nom et emplacement des trois dépôts de sel."
  ]],
  ["0.61.6", [
    "Barre et fenêtres en jeu aux couleurs de l’Œuf infernal.",
    "Recherche de carte élargie, onglets du guide, du carnet PL et de la chasse réorganisés."
  ]],
  ["0.61.5", [
    "Navigation • chaque onglet retrouve sa dernière rubrique. Les sous-menus restent accessibles en défilant.",
    "Guide des Dofus • filtre les séries par nom, par quête ou par progression.",
    "Carte, donjons, équipe et outils • champs plus lisibles, adaptés aux petites fenêtres."
  ]],
  ["0.61.4", [
    "Affichage • libellés lisibles et commandes adaptées à la largeur de la fenêtre."
  ]],
  ["0.61.3", [
    "Clic droit près de l’horloge • ouvrir Kompagnon, afficher ou masquer les overlays, accéder aux paramètres ou quitter.",
    "Si aucun overlay n’est ouvert, le menu te conduit directement au choix des fenêtres."
  ]],
  ["0.61.2", [
    "Équipe → Combat regroupe les tours, les annonces et le retour au chef.",
    "Recherche une rubrique, un outil ou un réglage depuis le haut de la fenêtre.",
    "Réglages → Affichage regroupe les fenêtres en jeu, la barre et le second écran."
  ]],
  ["0.61.0", [
    "Quêtes • positions vérifiées, choix du monde, suivi des collectes par personnage et signalement local.",
    "Dialogues • indices prudents et notes par étape. Les réponses incertaines restent à confirmer.",
    "Combat • retour optionnel au chef, indépendant de l’initiative. Reconnaissance locale expérimentale.",
    "Métiers • prix et stock par serveur, coût par lot et liste de courses.",
    "Forgemagie • observations personnelles séparées des simulations, avec correction de la saisie.",
    "Windows • démarrage sans console et prise en compte des points de quête intégrés."
  ]],
  ["0.60.0", [
    "📜 Guide de quêtes : la barre des persos ne montre plus que ceux dont la fenêtre Dofus est ouverte.",
    "💬 Dialogues : la bonne réplique à choisir s'affiche directement sous l'objectif (d'après Dofus pour les Noobs, source citée). Plus besoin de la taper.",
    "✨ Étapes plus aérées : chaque objectif est une carte, avec ses aides (répliques, objets, lieu, dialogue) rangées dedans, et une frise montre où tu en es dans la quête.",
    "🥚 Guide des Dofus complet (onglet Quêtes) : Ocre, Émeraude, Pourpre, Turquoise, Ébène, Ivoire, Ambre, Élémentaires, Vulbis, avec la toute première quête bien en vue (« Le réceptacle des Dofus ») et ton avancement par perso.",
    "🔮 Forgemagie (onglet Outils) : choisis un vrai équipement du jeu, l'assistant te dit quelle rune passer et dans quel ordre, avec les chances estimées et le puits. Mode Simulateur pour t'entraîner sans risque.",
    "📈 Métiers 1 → 200 (onglet Outils) : quoi fabriquer ou récolter à ton niveau, jusqu'à quand, et le parcours complet.",
    "📖 3 fiches de donjon de plus : 106 au total.",
  ]],
  ["0.59.9", [
    "⚙ Nouvel onglet Réglages : les vrais outils (minuteurs, carnet de farm, calculateurs, second écran) restent dans 🧰 Outils, tous les paramètres (son, raccourcis, affichage, barre, mises à jour, dépannage, avis) passent dans Réglages (Ctrl+6).",
    "Moins de défilement : chaque rubrique est repliée avec une ligne de résumé, un clic sur son titre l'ouvre. Kompagnon retient celles que tu laisses ouvertes.",
    "📖 15 fiches de donjon rédigées de plus (Meulou, Tournesol Affamé, Château Ensablé, Squelettes, Rasboul, Arche d'Otomaï, Brumen, Kardorim, Haute Truche, Kankreblath, Reine Nyée, Mastodontes, Magik Riktus, Fraktale, Waddicts) : 103 au total.",
  ]],
  ["0.59.8", [
    "🌍 English interface: Outils › Affichage › Langue → English. Les onglets, titres, boutons et bulles d'aide de la fenêtre principale passent en anglais. Les noms du jeu (monstres, quêtes, donjons) restent en français pour l'instant.",
  ]],
  ["0.59.7", [
    "🗺 Mini-map : elle retrouve tout de suite le bon monde en sortant d'un donjon ou d'une dimension (l'écran est relu plus souvent tant que la position n'est pas sûre).",
    "Barre flottante : fini la bascule vertical / horizontal en boucle quand on change de sens. En mode étendu, les noms sont raccourcis pour que la team ne prenne plus tout l'écran, et chaque pastille prend la couleur de son compte (la même que le cadre).",
    "💬 Donner mon avis (en haut à côté de « Quoi de neuf », ou onglet Outils) : une note, une idée ou un problème, envoyé directement. Sur chaque fiche de donjon : « Signaler une erreur sur cette fiche ».",
    "Retirés : le panneau des portails des dimensions (depuis Unity ils n'ont plus de position fixe) et la fiche de classe.",
  ]],
  ["0.59.6", [
    "🧭 Mode Aventure dans l'onglet Donjons : filtre par mode (normal, Aventure, Expéditions) et explication sur la fiche (monstres au niveau de ton équipe, moins d'ennemis, butin réduit ; obligatoire pendant les quêtes de La Source).",
    "✍ Les donjons qui ont une stratégie rédigée sont marqués dans la liste, avec un filtre pour ne voir qu'eux.",
  ]],
  ["0.59.5", [
    "🧮 Calculateurs (onglet Outils) : coût d'un craft (cherche l'objet, la recette du jeu s'affiche, mets tes prix et Kompagnon calcule le coût, le prix par objet et ton bénéfice ; tes prix sont retenus) et dégâts après résistances (% et fixes, plafond de 50 % pour un joueur).",
    "🖥 Second écran (Outils › Affichage) : un clic envoie le guide, le PL, la chasse, la mini-map et les vignettes sur ton autre écran. La barre reste près du jeu.",
    "🧭 20 stratégies de donjon de plus (88 en tout), arrivées par la mise à jour des données.",
  ]],
  ["0.59.4", [
    "🧭 Stratégies détaillées rédigées pour près de 70 donjons : les 7 de La Source (avec leurs versions Aventure), Frigost 3 (Harebourg, Klime, Missiz Frizz, Nileza, Sylargh), Koutoulou, Baleine, Dantinéa, Solar, Bethel, Dazak, Tal Kasha… et les classiques (Bouftou Royal, Scarafeuilles, Tofus, Forgerons, Bworks, Kimbo, Obsidiantre…). Pour chacun : l'astuce pour battre le boss, les salles, qui fait quoi, les pièges, la compo et les erreurs à éviter.",
    "Les Expéditions (Audace, Bravoure) reprennent la fiche du donjon d'origine.",
  ]],
  ["0.59.3", [
    "⚔ Fiches de donjon remplies toutes seules, pour tous les donjons : stratégie (niveau, éléments à jouer et à éviter, boss, monstres à gérer en premier, pièges comme le renvoi de dommages ou les retraits de PA/PM, clé), chaque défi avec sa vraie condition et un conseil de placement, les sorts et particularités du boss (ne peut pas être poussé…), et chaque monstre avec son niveau, ses PV et sa faiblesse.",
    "Plus rien à remplir : tes notes perso (stratégie, salles, défis) restent possibles mais repliées.",
  ]],
  ["0.59.2", [
    "🔧 Mise à jour en un clic plus solide : si Windows ou l'antivirus tient encore un fichier (« utilisé par un autre processus »), Kompagnon réessaie tout seul pendant quelques secondes au lieu d'échouer au premier clic.",
    "Barre flottante plus compacte : seul le perso actif affiche son nom, les autres gardent leur médaillon (nom au survol). La barre étendue (▣) montre tout.",
  ]],
  ["0.59.1", [
    "📖 Fiches de classe (onglet Équipe) : le Bellaphone par défaut, et toutes les autres classes au choix. Chaque sort avec son niveau d'obtention, son coût en PA, sa portée, ses lancers par tour et sa relance (données du jeu, DofusDB).",
  ]],
  ["0.59.0", [
    "🌾 Carnet de farm (onglet Outils) : dis ce que tu farmes, fais avancer le compteur (+1, +5, +10 ou un nombre), et Kompagnon calcule ton rythme à l'heure, les kamas à l'heure si tu donnes un prix, et garde tes records.",
    "📌 Marqueurs partagés : Maj + clic sur une case de la mini-map la montre à ton équipe. Les marqueurs des autres s'affichent en losange turquoise (2 h), avec leur nom au survol.",
    "📦 Alerte quand de nouvelles données arrivent en fond (après un patch par exemple), aussi sur ton téléphone si les notifs sont réglées.",
  ]],
  ["0.58.0", [
    "👥 Équipe par code (onglet Équipe) : crée une équipe et donne le code à tes amis (8 caractères, ex. K7M2-9QXP, à taper dans Kompagnon). Tu acceptes ou refuses chaque demande, tu choisis la durée du code, tu peux en générer un nouveau ou retirer quelqu'un.",
    "Vue Groupe : qui est en ligne, en pause ou hors ligne, sur quel perso, à quelle étape de quête (celles que chacun valide dans son guide). Les objectifs des autres apparaissent sur ta mini-map, et la quête que plusieurs d'entre vous font est signalée.",
    "Rendez-vous (ta position, /travel en un clic pour les autres), demande d'aide et messages tout prêts (« J'arrive ! », « On lance le donjon ? »…). Bouton « Pause du partage » pour ne plus rien envoyer.",
    "Relais gratuit ntfy.sh : rien à installer. Une seule équipe à la fois ; rien n'est lu ni envoyé au jeu.",
  ]],
  ["0.57.3", [
    "🗺 Fiches de donjon : un plan des salles (une ligne par salle, à remplir toi-même) et, sous chaque défi, « 📍 noter mon placement ». Tout reste sur ton PC, rien n'est recopié d'un guide.",
  ]],
  ["0.57.2", [
    "👥 Vue Écart (onglet Quêtes) : combien de quêtes chaque perso a terminées, sa quête en cours, et la liste des quêtes faites par un autre perso qu'il lui reste à rattraper (clic : ouverte dans le guide).",
    "Barre de persos en haut du guide : un clic pour suivre un autre perso. Nouveau réglage « Le guide suit le perso » (Outils) : Automatique (comme avant), Suggestion (la puce du perso passé devant clignote, tu cliques si tu veux) ou Manuel.",
    "◈ Nouvelles couches sur la carte : 🚪 passages et accès cachés (passages secrets, échelles, ascenseurs…), ⛩ temples de classe, 🔨 ateliers, ⚖ hôtels de vente, 🏦 banques, milices et enclos. Survole une case pour voir le nom.",
  ]],
  ["0.57.1", [
    "🌙 Parcours d'une soirée (onglet Donjons) : sur une fiche, « Ajouter à ma soirée » (3 donjons au plus). Kompagnon les remet dans l'ordre le plus court depuis ta position : le zaap le plus proche de chaque entrée et le nombre de cartes à marcher, ou « à pied » quand c'est plus court. Clic sur une étape : /travel de l'entrée copié.",
    "🧭 Chasse au trésor assistée sur la mini-map : quand un indice est trouvé, la carte se place dessus, la carte la plus probable est surlignée en or et les autres possibilités en pointillés, avec ton point de départ.",
  ]],
  ["0.57.0", [
    "🌊 Onglet Quêtes › La Source : les 9 quêtes de La Source dans l'ordre, de « Open Source » à « Le nouveau gardien », avec l'avancement de chaque perso (✔ terminée, ▶ en cours, ◎ prochaine) et le suivi du succès « Le héraut des siècles » qui donne le Dofus de la Source.",
    "🎯 Le drapeau d'objectif sait dans quel monde il est : il n'apparaît plus au mauvais endroit quand tu es dans une dimension, à Incarnam ou à La Source. Si l'objectif est dans un autre monde, la carte affiche ce monde au lieu d'une distance, et le /travel se copie quand même.",
    "Les repères (zaaps, donjons, portails) s'affichent aussi dans les autres mondes.",
    "⚔ Donjon repéré : quand le nom de zone lu dans le coin de l'écran est celui d'un donjon (2 lectures de suite), le bouton ⚔ de la barre clignote et la carte propose « Ouvrir la fiche ». Il s'éteint quand tu sors. Réglage dans Outils › Affichage : Suggérer (par défaut), Ouvrir la fiche tout seul, ou Désactivé.",
  ]],
  ["0.56.10", [
    "📦 Données à jour sans nouvelle version : les positions vérifiées, les événements (codes Zabelle…), les mondes et La Source arrivent maintenant dans un petit paquet téléchargé en fond (au lancement puis toutes les 6 h), vérifié par SHA-256. Il sert au démarrage suivant.",
    "Outils › Mises à jour : version des données, ↻ Vérifier, ↩ retour aux données d'avant ou à celles de l'appli.",
  ]],
  ["0.56.9", [
    "La Source intégrée à Kompagnon : ses 7 donjons (Arène Vitrifiée, Archives d'Écorce, Cachette du Vent Voyageur, Puits des Ombrâmes, Ordalie des Justes, Échos Hiératiques, Pinacle du Temple), leurs boss et leurs entrées marchent même sans Internet. Bouton 🌊 La Source dans l'onglet Donjons.",
    "Carte : toutes les sous-zones de La Source reconnues (y compris les zones des donjons).",
  ]],
  ["0.56.8", [
    "Onglet Donjons › Bestiaire : toutes les familles de monstres du jeu (dont les Créatures de la Source), recherche par nom, et pour chaque monstre ses niveaux, PV, résistances, faiblesse, butins avec leur taux et les zones où il vit (clic = /travel).",
  ]],
  ["0.56.7", [
    "Carte › Portails des dimensions : copie la position d'un portail (Enutrosor, Srambad, Xélorium, Ecaflipus) puis « 📋 Coller ». Kompagnon garde la date et te dit quand elle est à revérifier ; /travel en un clic.",
    "Mini-map : bouton ◈ Couches pour afficher les zaaps, zaapis, donjons et tes portails notés (nom au survol).",
    "Recherche rapide (Ctrl+Espace) universelle : elle trouve aussi les quêtes (ouvertes dans le guide), les objets (nom copié pour l'hôtel de vente) et tes portails.",
  ]],
  ["0.56.6", [
    "Guide : sous chaque objectif, ce qu'il faut récupérer même quand le jeu ne le dit pas (ex. « 5 × Pépite aurifère » pour la Gaufren Or), avec les monstres qui le lâchent et leur zone.",
    "Recettes : pour chaque ingrédient qui ne se fabrique pas, les monstres à taper et où les trouver.",
    "💬 Ce que dit le PNJ : l'explication du PNJ, repliée sous l'objectif, pour ne plus rester bloqué.",
  ]],
  ["0.56.5", [
    "Carte : en sortant d'une dimension (Enutrosor…), la mini-map revient toute seule sur le Monde des Douze.",
    "Monde mieux reconnu : seul le nom écrit juste au-dessus des coordonnées compte (fini le « Labyrinthe du Minotoror » dans l'Enutrosor). ⚙ Position › Mes corrections liste ce que tu as corrigé, avec ✕ pour oublier une erreur.",
    "Le bouton de position ne passe plus au rouge quand tu restes sur la même case ou que Kompagnon est devant le jeu.",
    "Guide : 💬 sous les dialogues des quêtes, note la bonne réponse une fois, elle s'affiche en vert pour tous tes persos (🔎 ouvre la solution si besoin).",
  ]],
  ["0.56.4", [
    "Carte : un bouton d'état de la position toujours visible en haut (vert = lue toute seule, orange = douteuse, rouge qui clignote = pas lue). En rouge, un clic lance le calibrage, et si rien n'est lu pendant 45 s, Kompagnon te le propose de lui-même.",
  ]],
  ["0.56.3", [
    "Position : « Tester maintenant » montre chaque essai de lecture (texte lu ou erreur de Windows) et un bouton 📋 Copier le diagnostic, pour trouver pourquoi les coordonnées ne sont pas lues. La capture préparée est aussi gardée (position-capture-texte.bmp).",
  ]],
  ["0.56.2", [
    "Mises à jour quasi instantanées : dès qu'une nouvelle version sort, Kompagnon le sait en quelques secondes (sonnette ntfy envoyée à la sortie) et te propose de l'installer. Sinon, il revérifie toutes les 15 minutes (avant : 6 heures).",
  ]],
  ["0.56.1", [
    "Position automatique corrigée : la capture du coin de l'écran sortait toute blanche (les cadres de couleur de Kompagnon étaient pris pour une fenêtre posée sur le jeu). Refais « 🎯 Calibrer » une fois.",
    "Lecture plus solide : 5 façons de préparer l'image au lieu de 2, et les grands écrans (2K, 4K) ne dépassent plus la limite de la lecture de Windows.",
    "Carte multi-monde : Kompagnon reconnaît maintenant les sous-zones de l'Enutrosor, Srambad, Xélorium, Ecaflipus, Osavora et Incarnam même sans le nom du monde.",
    "Onglet Donjons : fiches des ~200 donjons (DofusDB) avec ta stratégie à toi en premier, les défis et succès (pour info), le boss (PV, résistances, faiblesse), la clé, les monstres et l'entrée en /travel.",
    "DofusDB en panne : 3 nouveaux essais (1, 2 puis 4 s), puis les données gardées sur ton PC avec leur date, et un bouton Réessayer.",
    "Histoire de Zabelle : chapitre 8, code ONION, avec ses cases.",
  ]],
  ["0.56", [
    "Kompagnon en 5 onglets : Carte, Quêtes, Donjons, Équipe, Outils. (Envie de l'ancienne page unique ? Outils › Affichage › « Ancienne interface ».)",
    "Mixeur de son : la fenêtre Dofus devant garde son volume, les autres baissent à 15 % en fondu. Profils par perso (« Toujours entendre », niveau à part), pause d'un clic. Onglet Outils.",
    "Carte multi-monde : Incarnam, Enutrosor, Srambad, Xélorium, Ecaflipus, La Source… Kompagnon reconnaît le monde au nom de la zone, avec un score de confiance (marqueur gris si la lecture est douteuse) et un sélecteur pour corriger.",
    "Assistant de calibration 🎯 : il essaie plusieurs zones de lecture et garde la meilleure ; il se propose tout seul si la résolution ou l'échelle de Windows change.",
    "Barre flottante repensée : 3 tailles (◧ réduite, normale, étendue), elle se colle aux bords de l'écran, boutons à choisir et réordonner (Outils › Affichage), pastilles de statut (position, son) et bouton ⚔ Donjon.",
    "Ctrl+Maj+H cache tout l'overlay d'un coup (et le remontre). Ctrl+Maj+J : clic à travers, la souris passe vers le jeu (👻 sur la barre pour le couper).",
    "Fenêtres en jeu : mode compact et opacité commune pour le guide, le PL, la chasse et la carte.",
    "Mode sûr 🛡 : si une fonction plante, Kompagnon la coupe et continue de tourner ; un rapport est prêt à copier dans Outils › Dépannage (rien n'est envoyé).",
  ]],
  ["0.55", [
    "Mise à jour automatique au lancement : quand une nouvelle version sort, Kompagnon l'installe tout seul (petit bandeau de 5 s pour annuler). Décochable dans Réglages › Mises à jour.",
    "Filet de sécurité : tes réglages sont sauvegardés avant chaque mise à jour, et « ↩ Revenir à cette version » dans les Réglages remet la version d'avant si la nouvelle te plaît pas.",
    "Carte des quêtes : le 🎯 suit tes coches et le guide passe tout seul à l'étape suivante, ✓ directement depuis la carte, une couleur par quête, et un 🚩 pour chaque perso de la team.",
    "Tournée de la team : la carte range les objectifs de tous tes persos dans l'ordre le plus court depuis ta position, « ▶ prochain arrêt » copie le /travel.",
    "Touche « objectif fait » (Ctrl+Maj+O, réglable) : le guide coche l'étape en cours et Ariane lit la suite. Rien n'est envoyé au jeu.",
    "Vignettes façon EVE-O : les persos inactifs sont estompés, zoom au survol, et la vignette du perso dont c'est le tour pulse.",
    "Checklist : tâches « chaque semaine » (remise le lundi par défaut, réglable) et comptes à rebours avant les remises du jour et de la semaine.",
    "Alertes sur le téléphone (onglet Team) : déconnexion d'un perso, et « Tour de … » quand tu n'es pas devant le PC, via l'appli gratuite ntfy.",
  ]],
  ["0.54", [
    "Mini-map v2 : la vraie carte du monde des Douze (gardée sur ton PC après la 1re ouverture, marche ensuite sans internet).",
    "Position automatique sur la carte : Kompagnon lit la zone et les coordonnées affichées en haut à gauche du jeu (lecture de l'écran par Windows, rien n'est lu dans le jeu). À tester avec « ⚙ Position > Tester maintenant ». Sinon : coordonnées copiées, ou 📍 puis clic sur la carte.",
    "Suivi de quête : drapeau 🎯 sur la carte pour le prochain objectif du guide, avec la distance et le /travel en un clic. Et un bouton 📍 dans la chasse pour partir de ta position.",
    "Son par perso corrigé : le son suit maintenant la fenêtre Dofus vraiment au premier plan (vérifié 4 fois par seconde), même quand Windows ne prévient pas du changement.",
    "Corrigé : le point rouge « ● Problème » au démarrage (les fenêtres se créaient avant que Kompagnon soit prêt).",
  ]],
  ["0.53", [
    "Nouveau look « Dragon » sur toutes les fenêtres : nuit, améthyste et ambre, nouvelles polices plus lisibles.",
    "⏳ Événements : nouvel onglet dans le guide de quêtes pour les quêtes qui ne restent pas dans le jeu. Premier arrivé : l'Histoire de Zabelle (série Welsh & Shedar) avec les codes BARLEY à CORN copiables en un clic, la date de sortie de chaque chapitre, les positions /travel et le succès « La reine noire de la cité blanche ».",
    "Gardien de la team : Kompagnon te prévient (voix + bip) si un perso se déconnecte ou si une fenêtre Dofus plante. Plus le temps de jeu par perso (jour et semaine), un rappel de pause, l'anti-veille du PC tant que Dofus est ouvert et un pense-bête 📝 par perso.",
    "Mini-map : la carte du monde, les zones des monstres (clic = /travel copié) et les cases déjà visitées.",
    "Guide et chasse propres à chaque perso : ouverts sur un perso, ils se cachent quand tu passes sur un autre et reviennent avec lui.",
    "Bouton ✕ : petite fenêtre « Réduire près de l'horloge / Quitter », avec « Se souvenir de mon choix ».",
    "La fenêtre principale est rangée en 5 onglets : Team, Combat, Journée, Outils et Réglages. Fini le gros pavé, chaque onglet a de la place. Kompagnon se rouvre sur le dernier onglet choisi (Ctrl+1 à Ctrl+5 pour passer de l'un à l'autre).",
    "Petites pastilles sur les onglets : où en est la checklist du jour, combien de minuteurs tournent (et ⏰ quand l'un est fini).",
    "« Quoi de neuf » et le bandeau de mise à jour prennent beaucoup moins de place : petit panneau qui se ferme d'un clic à côté, anciennes versions repliées, notes de la mise à jour derrière « Détails ».",
    "Archives des minuteurs (bouton 📜 dans l'onglet Outils) : chaque minuteur fini, arrêté ou rangé y est gardé. Filtre par type, perso ou issue, bilan de tes runs de donjon (meilleur temps, moyenne), relance en un clic et suppression en lot. Nouveau modèle « Donjon 45 min ».",
    "La disposition automatique des fenêtres (grille, 1 + 3…) a été retirée, comme demandé : Kompagnon ne déplace plus jamais tes fenêtres Dofus.",
  ]],
  ["0.50", [
    "Grosse mise à jour : 8 nouveautés d'un coup !",
    "Son seulement sur le perso actif : les autres fenêtres Dofus deviennent muettes (c'est Windows qui coupe, comme le mélangeur de volume). Activé d'office, décochable dans la fenêtre principale.",
    "Cadres de couleur : chaque fenêtre Dofus a un liseré de sa couleur avec le nom du perso. Couleur au choix en cliquant sur la pastille à gauche du nom dans « Ma team ».",
    "Minuteurs (enclos, craft, événement ou le tien : « 12h », « 1h30 »…) qui continuent même Kompagnon fermé, avec une petite alerte au-dessus du jeu. Et un chrono de run dans le carnet PL : record, moyenne, temps par combat.",
    "Annonce du tour : en combat, Kompagnon dit « Tour de Cra » pour le perso qui doit jouer (coupé par défaut, à cocher dans « Raccourcis et affichage »).",
    "Almanax de la semaine : onglet « 7 jours » avec les offrandes et bonus, et un bouton pour copier la liste des offrandes.",
    "Checklist du jour : une colonne par perso (Almanax, Kolizéum, répétables, chasse… et tes propres tâches), remise à zéro chaque jour à minuit, avec une flamme 🔥 pour les séries.",
    "Recherche rapide : Ctrl + Espace, même en jeu. Tape un monstre, un donjon, un PNJ, une zone ou des coordonnées : Entrée copie le /travel.",
    "Vignettes live : un panneau avec une miniature en direct de chaque fenêtre Dofus, clic = tu passes sur ce perso (dessinées par Windows, aucune capture).",
  ]],
  ["0.40", [
    "Nouveau look façon Dofus pour toutes les fenêtres en jeu : bois sombre, liserés dorés, texte parchemin, boutons dorés et barre de team en médaillons.",
    "Plus compact et plus discret au-dessus du jeu : textes et boutons un cran plus petits, en-têtes plus fins.",
    "Nouveau réglage « Taille des fenêtres en jeu » (Petite 80 %, Compacte 90 %, Normale, Grande 115 %) : ça s'applique tout de suite à la barre, au guide, au carnet PL et à la chasse.",
  ]],
  ["0.39", [
    "Narration : la vraie voix naturelle d'Ariane, enfin ! Avant, le guide retombait sur une voix Windows robotique. Maintenant Kompagnon demande la voix directement au service de Microsoft (le même que la lecture à voix haute d'Edge).",
    "Choix de 8 voix naturelles françaises (Ariane, Denise, Vivienne, Éloïse, Henri, Rémy, et des voix belge et québécoise). Il faut Internet ; sans Internet, une voix Windows prend le relais et le choix de voix passe en orange.",
  ]],
  ["0.38", [
    "Carnet PL refait : deux onglets clairs, « Je PL » (tu vends des combats) et « On me PL » (quelqu'un te fait passer des combats).",
    "Une ligne par personne : coche, pseudo, combats faits / achetés et ce qu'il doit. Un clic sur la ligne ouvre sa fiche : acheter, encaisser, message, et ✎ Modifier pour tout corriger (pseudo, combats, montant payé, note).",
    "Le gros bouton reste toujours en bas : « Combat terminé » pour tes clients, « +1 combat fait » quand on te PL (ou Ctrl+Entrée), avec ↶ pour annuler.",
    "On me PL : note pour quel perso (Cra, Eni…), où, le prix et si tu as payé. Tu peux archiver un PL quand tu veux, le reprendre ou vider les archives.",
  ]],
  ["0.37", [
    "Kompagnon surveille les nouvelles versions en arrière-plan : si tu le laisses ouvert, il regarde toutes les 6 heures s'il y a une mise à jour (même après une mise en veille du PC).",
    "Bandeau de mise à jour : nouveau bouton « Plus tard ». Il ne te redemande plus pour cette version, même après un redémarrage ; un petit lien « ⬆ 0.xx disponible » reste en haut pour l'installer quand tu veux.",
  ]],
  ["0.36", [
    "Narration des quêtes : clique sur le haut-parleur 🔇 en haut du guide et une voix (Ariane, voix naturelle de Microsoft) te lit chaque étape et ses positions quand tu avances dans la quête.",
    "La voix est coupée par défaut et ton choix est gardé. Tu peux changer de voix, relire l'étape (↻) ou arrêter la lecture (■).",
  ]],
  ["0.35", [
    "Mise à jour en un clic : quand une nouvelle version sort, clique sur « Installer maintenant ». Kompagnon la télécharge (avec la progression), se remplace et redémarre tout seul. Plus besoin de dézipper !",
    "Tes réglages, ta team et ton ordre de combat sont gardés. Si quelque chose coince, tout est remis comme avant et tu peux toujours télécharger à la main.",
  ]],
  ["0.34", [
    "Kompagnon se souvient de l'ordre de combat de ta team : plus besoin de refaire un combat après avoir relancé l'appli, la barre est tout de suite dans le bon ordre.",
    "Un perso qui se reconnecte reprend directement sa place dans l'ordre.",
  ]],
  ["0.33", [
    "Correction de la vérification des mises à jour : fonctionne même si le fichier de config existait avant la v0.32. Elle se refait toutes les 6 heures si l'appli reste ouverte.",
    "Chasse au trésor plus fiable : Kompagnon utilise la vraie base de chasse de DofusDB et donne la carte exacte dans la direction indiquée.",
    "La barre, le guide, le carnet PL et la chasse reviennent à la place où tu les avais laissés.",
    "La barre et le guide suivent tout de suite quand tu cliques toi-même sur une fenêtre Dofus.",
    "Icône près de l'horloge : afficher / cacher la barre, et ouvrir le dossier de Kompagnon.",
  ]],
  ["0.32", ["Mises à jour automatiques ! Kompagnon vérifie tout seul s'il y a une nouvelle version au démarrage.", "Lien de téléchargement direct si une nouvelle version est disponible."]],
  ["0.31", ["L'appli s'appelle désormais Kompagnon ! Nouveau logo original style fantasy.", "Renommage complet (titre, fenêtres, icône)."]],
  ["0.30", ["Almanax : image de l'item affichée à côté de l'offrande.", "Carnet PL : onglet « Suivi » pour quand c'est toi le client — vérifie que le PLeur fait bien tous les combats."]],
  ["0.29", ["Almanax : se met à jour tout seul au passage à minuit (si l'appli reste ouverte).", "Bouton pour ouvrir le dossier de Kompagnon (réglages et journal)."]],
  ["0.28", ["Guide : accès rapide aux quêtes récemment ouvertes.", "Almanax du guide cliquable pour copier l'offrande."]],
  ["0.27", ["Carnet PL : indicateur kamas/heure dans le résumé de la session."]],
  ["0.26", ["Almanax : onglet Demain pour préparer l'offrande à l'avance, et offrande cliquable pour copier son nom.", "Almanax aussi affiché dans l'overlay du guide."]],
  ["0.25", ["Almanax du jour : offrande à préparer, bonus et kamas, directement dans l'organiseur.", "Vérification de mise à jour (quand une adresse de mise à jour est configurée).", "Bouton « Quoi de neuf » avec l'historique des nouveautés."]],
  ["0.24", ["Chasse au trésor : les indices sont trouvés automatiquement (base DofusDB).", "Carnet PL : suppression d'un PL archivé.", "Partage des positions de quêtes avec ta team."]],
  ["0.22", ["Ordre des fenêtres appris tout seul pendant le combat.", "Carnet PL plus maniable (ajout de combats en un clic)."]],
];

// « Quoi de neuf » (v0.51) : petit panneau flottant par-dessus la fenêtre (il ne pousse plus
// le contenu). Seule la dernière version est dépliée, les anciennes sont repliées.
// Un point doré sur le lien tant que les nouveautés de cette version n'ont pas été vues.
function neufBlocVersion(v, lignes) {
  const bloc = document.createElement("div");
  bloc.className = "neuf-version";
  const t = document.createElement("div");
  t.className = "neuf-num";
  t.textContent = "Version " + v;
  bloc.append(t);
  const ul = document.createElement("ul");
  for (const l of lignes) {
    const li = document.createElement("li");
    li.textContent = l;
    ul.append(li);
  }
  bloc.append(ul);
  return bloc;
}
function pointNeuf() {
  const b = $("quoi-de-neuf");
  if (!b) return;
  let vu = "";
  try { vu = localStorage.getItem("neuf-vu") || ""; } catch (_) {}
  const existant = b.querySelector(".neuf-point");
  const afficher = vu !== QUOI_DE_NEUF[0][0];
  if (afficher && !existant) {
    const p = document.createElement("span");
    p.className = "neuf-point";
    p.title = "Nouveautés pas encore vues";
    b.append(p);
  } else if (!afficher && existant) existant.remove();
}
function fermerQuoiDeNeuf() {
  const z = $("panneau-neuf");
  if (z) z.style.display = "none";
}
function afficherQuoiDeNeuf() {
  const z = $("panneau-neuf");
  if (!z) return;
  if (z.style.display !== "none") { fermerQuoiDeNeuf(); return; }
  z.innerHTML = "";
  const titre = document.createElement("h3");
  titre.textContent = "Nouveautés";
  const croix = document.createElement("button");
  croix.className = "lien";
  croix.textContent = "Fermer";
  croix.addEventListener("click", fermerQuoiDeNeuf);
  titre.append(croix);
  z.append(titre);
  const [v0, l0] = QUOI_DE_NEUF[0];
  z.append(neufBlocVersion(v0, l0));
  const anciennes = document.createElement("details");
  anciennes.className = "neuf-anciennes";
  const resume = document.createElement("summary");
  resume.textContent = "Versions précédentes";
  anciennes.append(resume);
  for (const [v, lignes] of QUOI_DE_NEUF.slice(1)) anciennes.append(neufBlocVersion(v, lignes));
  z.append(anciennes);
  z.style.display = "block";
  try { localStorage.setItem("neuf-vu", v0); } catch (_) {}
  pointNeuf();
}
// Clic à côté du panneau ou Échap : il se referme.
document.addEventListener("click", (e) => {
  const z = $("panneau-neuf");
  if (!z || z.style.display === "none") return;
  if (z.contains(e.target) || (e.target.closest && e.target.closest("#quoi-de-neuf"))) return;
  fermerQuoiDeNeuf();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fermerQuoiDeNeuf(); });

// Vérifie s'il existe une version plus récente ; si oui, le bandeau propose de l'installer.
// Appelé au démarrage, puis à chaque « maj-disponible » (vérification en fond toutes les 15 min + sonnette ntfy).
let majEnCours = false;
let majProposee = null;
// MAJ automatique : seulement dans les premières minutes après l'ouverture (jamais en pleine
// partie), et pas juste après une MAJ (évite toute boucle si la release est mal étiquetée).
let vientDEtreMisAJour = false;
let majAutoFaite = false;
const DELAI_MAJ_AUTO_S = 5;
const FENETRE_LANCEMENT_MS = 3 * 60 * 1000;
function majAutoPossible(maj) {
  return config.maj_auto !== false && maj.installable && !vientDEtreMisAJour && !majAutoFaite
    && maj.version !== (config.maj_auto_sauf || "")
    && performance.now() < FENETRE_LANCEMENT_MS;
}
// Version pour laquelle on a cliqué « Plus tard » : son bandeau ne revient plus tout seul
// (même après un redémarrage), seulement un petit lien en haut. Une version plus récente, si.
function majIgnoree() {
  try { return localStorage.getItem("maj-ignoree") || ""; } catch (_) { return ""; }
}
async function verifierMaj() {
  const z = $("banniere-maj");
  if (!z || majEnCours) return;
  try {
    const maj = await invoke("verifier_maj");
    if (!maj || majEnCours) return;
    majProposee = maj;
    if (majAutoPossible(maj)) { majAutomatique(maj); return; }
    if (maj.version === majIgnoree()) { rappelMaj(maj); return; }
    // Bandeau déjà là pour cette version (ou confirmation en cours) : on n'y touche pas.
    if (z.style.display !== "none" && z.dataset.version === maj.version) return;
    bandeauMaj(maj);
  } catch (_) {
    // Pas d'adresse configurée ou injoignable : on ne dit rien.
  }
}

// Petit lien discret « ⬆ 0.37 disponible » à côté de « Quoi de neuf ».
function rappelMaj(maj) {
  const zone = $("maj-discret"), b = $("maj-rappel");
  if (!zone || !b) return;
  if (!maj) { zone.style.display = "none"; return; }
  b.textContent = "⬆ " + maj.version + " disponible";
  zone.style.display = "";
}

function plusTardMaj(maj) {
  try { localStorage.setItem("maj-ignoree", maj.version); } catch (_) {}
  const z = $("banniere-maj");
  z.style.display = "none";
  z.innerHTML = "";
  rappelMaj(maj);
}

function boutonMaj(texte, classe, action) {
  const b = document.createElement("button");
  if (classe) b.className = classe;
  b.textContent = texte;
  b.addEventListener("click", action);
  return b;
}

function telechargerALaMain(maj) {
  return boutonMaj(maj.installable ? "Télécharger à la main" : "Télécharger", maj.installable ? "lien" : "principal",
    () => invoke("ouvrir_lien", { url: maj.url }).catch((e) => message(e, "erreur")));
}

// Bandeau : « Nouvelle version… » + Installer maintenant (ou Télécharger si pas installable).
function bandeauMaj(maj, erreur) {
  const z = $("banniere-maj");
  z.innerHTML = "";
  z.dataset.version = maj.version;
  rappelMaj(null);
  const txt = document.createElement("span");
  txt.className = "maj-texte";
  txt.textContent = erreur
    ? erreur.replace(/[.!\s]*$/, ".") + " Tu peux réessayer ou télécharger la version " + maj.version + " à la main."
    : "⬆ Nouvelle version " + maj.version + " disponible.";
  if (!erreur && maj.notes) txt.title = maj.notes;
  z.append(txt);
  const actions = document.createElement("span");
  actions.className = "maj-actions";
  if (maj.installable) actions.append(boutonMaj(erreur ? "Réessayer" : "Installer maintenant", "principal", () => confirmerMaj(maj)));
  if (maj.url) actions.append(telechargerALaMain(maj));
  if (!erreur && maj.notes) {
    // Les notes de la release restent repliées : un clic sur « Détails » les montre.
    const notes = document.createElement("span");
    notes.className = "maj-notes";
    notes.textContent = maj.notes;
    notes.hidden = true;
    actions.append(boutonMaj("Détails", "lien", () => (notes.hidden = !notes.hidden)));
    actions.append(boutonMaj("Plus tard", "lien", () => plusTardMaj(maj)));
    z.append(actions, notes);
  } else {
    actions.append(boutonMaj("Plus tard", "lien", () => plusTardMaj(maj)));
    z.append(actions);
  }
  z.style.display = "flex";
}

// Demande confirmation avant d'installer (Kompagnon va se fermer et redémarrer).
function confirmerMaj(maj) {
  const z = $("banniere-maj");
  z.innerHTML = "";
  const txt = document.createElement("span");
  txt.className = "maj-texte";
  txt.textContent = "Installer la version " + maj.version + " maintenant ? Kompagnon va la télécharger, se fermer et redémarrer tout seul (quelques secondes). Tes réglages, ta team et ton ordre de combat sont gardés.";
  z.append(txt);
  const actions = document.createElement("span");
  actions.className = "maj-actions";
  actions.append(boutonMaj("Oui, installer", "principal", () => installerMaj(maj)));
  actions.append(boutonMaj("Pas maintenant", "", () => bandeauMaj(maj)));
  z.append(actions);
}

async function installerMaj(maj) {
  const z = $("banniere-maj");
  majEnCours = true;
  z.innerHTML = "";
  const txt = document.createElement("span");
  txt.className = "maj-texte";
  txt.id = "maj-etat";
  txt.textContent = "Téléchargement de la version " + maj.version + "…";
  const barre = document.createElement("progress");
  barre.id = "maj-progression";
  barre.max = 100;
  z.append(txt, barre);
  let arreter = null;
  try {
    arreter = await listen("maj-progression", (e) => afficherProgressionMaj(e.payload, maj.version));
  } catch (_) {}
  try {
    await invoke("installer_maj");
    // L'appli va se fermer et la nouvelle version démarrer.
    txt.textContent = "Version " + maj.version + " installée : Kompagnon redémarre…";
    barre.value = 100;
  } catch (e) {
    majEnCours = false;
    if (arreter) arreter();
    message(String(e), "erreur");
    bandeauMaj(maj, String(e));
  }
}

// Bandeau « installation automatique dans 5 s » avec Annuler / Installer tout de suite.
let minuterieMajAuto = null;
function majAutomatique(maj) {
  const z = $("banniere-maj");
  majAutoFaite = true;
  z.dataset.version = maj.version;
  z.innerHTML = "";
  const txt = document.createElement("span");
  txt.className = "maj-texte";
  txt.id = "maj-auto-texte";
  const actions = document.createElement("span");
  actions.className = "maj-actions";
  const arreter = () => { clearInterval(minuterieMajAuto); minuterieMajAuto = null; };
  actions.append(boutonMaj("Installer tout de suite", "principal", () => { arreter(); installerMaj(maj); }));
  actions.append(boutonMaj("Annuler", "lien", () => {
    arreter();
    message("Mise à jour automatique annulée. Tu peux l'installer quand tu veux depuis le bandeau.");
    bandeauMaj(maj);
  }));
  z.append(txt, actions);
  z.style.display = "flex";
  let reste = DELAI_MAJ_AUTO_S;
  const ecrire = () => {
    txt.textContent = "⬆ Nouvelle version " + maj.version + " : installation automatique dans " + reste + " s…";
  };
  ecrire();
  minuterieMajAuto = setInterval(() => {
    reste -= 1;
    if (reste <= 0) { arreter(); installerMaj(maj); return; }
    ecrire();
  }, 1000);
}

function afficherProgressionMaj(p, version) {
  const txt = $("maj-etat");
  const barre = $("maj-progression");
  if (!txt || !barre) return;
  if (p.etape === "telechargement") {
    if (p.total) {
      const pct = Math.min(100, Math.round((p.recu / p.total) * 100));
      barre.value = pct;
      txt.textContent = "Téléchargement de la version " + version + "… " + pct + " % (" + (p.recu / 1048576).toFixed(1) + " / " + (p.total / 1048576).toFixed(1) + " Mo)";
    } else {
      barre.removeAttribute("value");
      txt.textContent = "Téléchargement de la version " + version + "… " + (p.recu / 1048576).toFixed(1) + " Mo";
    }
  } else if (p.etape === "installation") {
    barre.value = 100;
    txt.textContent = "Installation de la version " + version + "…";
  } else if (p.etape === "redemarrage") {
    barre.value = 100;
    txt.textContent = "Version " + version + " installée : Kompagnon redémarre…";
  }
}

// Juste après une mise à jour automatique : on le dit et on montre les nouveautés.
async function annoncerMiseAJour() {
  try {
    if (await invoke("vient_d_etre_mis_a_jour")) {
      // Plus de gros panneau qui s'ouvre tout seul : un message et le point doré sur « Quoi de neuf ».
      message("Kompagnon est à jour : version " + $("version").textContent.replace(/^v/, "") + " installée ✓ (clique sur « Quoi de neuf » en haut)");
      return true;
    }
  } catch (_) {}
  return false;
}

// Date locale (celle du PC) décalée de `offset` jours, au format AAAA-MM-JJ.
function dateLocale(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// 0 = aujourd'hui, 1 = demain, "semaine" = les 7 prochains jours (onglet retenu d'une fois sur l'autre).
let almaJour = localStorage.getItem("alma-onglet") === "semaine" ? "semaine" : 0;

const JOURS_COURTS = gameText.en ? ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"] : ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

// « mer. 16 » à partir de « 2026-12-16 » (sans décalage de fuseau).
function jourCourt(iso) {
  const [a, m, j] = iso.split("-").map(Number);
  const d = new Date(a, m - 1, j);
  return JOURS_COURTS[d.getDay()] + " " + j;
}

async function copierOffrande(nom) {
  try { await invoke("copier", { texte: nom }); message("Offrande copiée : « " + nom + " »."); }
  catch (e) { message(e, "erreur"); }
}

// Almanax de la semaine : une ligne compacte par jour (date, image, offrande, bonus), un seul appel réseau.
async function afficherSemaine(corps) {
  const jours = await invoke("almanax_semaine", { english:gameText.en, debut: dateLocale(0) });
  corps.innerHTML = "";
  const liste = document.createElement("div");
  liste.className = "alma-semaine";
  const auj = dateLocale(0), dem = dateLocale(1);
  for (const a of jours) {
    const ligne = document.createElement("div");
    ligne.className = "alma-jour" + (a.date === auj ? " aujourdhui" : "");
    ligne.title = (a.bonus_detail ? a.bonus_detail + " — " : "") + (a.bonus || "")
      + (a.kamas ? "\nRécompense : " + a.kamas.toLocaleString("fr-FR") + " kamas" : "");

    const date = document.createElement("div");
    date.className = "alma-date";
    date.textContent = a.date === auj ? "Auj." : a.date === dem ? "Dem." : jourCourt(a.date);
    if (a.date === auj || a.date === dem) date.title = jourCourt(a.date);
    ligne.append(date);

    const img = document.createElement("img");
    img.className = "alma-item-img petite";
    img.width = 26; img.height = 26; img.alt = "";
    if (a.image) { img.src = a.image; img.onerror = () => img.style.visibility = "hidden"; }
    else img.style.visibility = "hidden";
    ligne.append(img);

    const texte = document.createElement("div");
    texte.className = "alma-jour-texte";
    const off = document.createElement("button");
    off.className = "alma-offrande";
    off.title = "Copier le nom de l'offrande (pour la chercher en HDV)";
    off.textContent = a.quantite + " × " + gameText.item(a.item_id,a.offrande);
    off.addEventListener("click", () => copierOffrande(gameText.item(a.item_id,a.offrande)));
    texte.append(off);
    if (a.bonus) {
      const b = document.createElement("div");
      b.className = "alma-jour-bonus";
      b.textContent = a.bonus;
      texte.append(b);
    }
    ligne.append(texte);
    liste.append(ligne);
  }
  corps.append(liste);
  const selection=panierCommun.week(jours,liste);

  // Petit plus : toute la liste de courses de la semaine en un clic.
  const pied = document.createElement("div");
  pied.className = "alma-pied";
  const tout = document.createElement("button");
  tout.className = "lien";
  tout.textContent = "📋 Copier la liste des offrandes";
  tout.title = "Copie les offrandes sélectionnées pour les personnages choisis";
  tout.addEventListener("click", async () => {
    const selected=selection();
    if(!selected.length)return;
    const texteListe = selected.map((a) => jourCourt(a.date) + " : " + a.quantite + " × " + gameText.item(a.item_id,a.offrande)).join("\n");
    try { await invoke("copier", { texte: texteListe }); message("Offrandes de la semaine copiées (" + selected.length + " jours)."); }
    catch (e) { message(e, "erreur"); }
  });
  pied.append(tout);
  corps.append(pied);
}

// Almanax : l'offrande vient de l'API du jeu ; on peut voir aujourd'hui, demain ou toute la semaine.
async function chargerAlmanax() {
  const zone = $("almanax");
  if (!zone) return;
  zone.innerHTML = "";
  const titre = $("titre-almanax");
  if (titre) titre.textContent = almaJour === "semaine" ? "Almanax de la semaine" : "Almanax du jour";

  const onglets = document.createElement("div");
  onglets.className = "alma-onglets";
  for (const [dec, nom] of [[0, "Aujourd'hui"], [1, "Demain"], ["semaine", "7 jours"]]) {
    const b = document.createElement("button");
    b.className = "alma-onglet" + (almaJour === dec ? " actif" : "");
    b.textContent = nom;
    b.addEventListener("click", () => {
      almaJour = dec;
      localStorage.setItem("alma-onglet", dec === "semaine" ? "semaine" : "jour");
      chargerAlmanax();
    });
    onglets.append(b);
  }
  zone.append(onglets);

  const corps = document.createElement("div");
  corps.textContent = "Chargement…";
  zone.append(corps);
  if (almaJour === "semaine") {
    try { await afficherSemaine(corps); }
    catch (e) { corps.textContent = "Almanax de la semaine indisponible (vérifie ta connexion)."; }
    return;
  }
  try {
    const a = await invoke("almanax", { english:gameText.en, date: dateLocale(almaJour) });
    corps.innerHTML = "";
    // Ligne offrande avec image de l'item
    const ligneOff = document.createElement("div");
    ligneOff.className = "alma-ligne-offrande";
    if (a.image) {
      const img = document.createElement("img");
      img.src = a.image;
      img.alt = gameText.item(a.item_id,a.offrande);
      img.className = "alma-item-img";
      img.width = 40;
      img.height = 40;
      img.onerror = () => img.style.display = "none";
      ligneOff.append(img);
    }
    const off = document.createElement("button");
    off.className = "alma-offrande";
    off.title = "Copier le nom de l'offrande (pour la chercher en HDV)";
    off.textContent = a.quantite + " × " + gameText.item(a.item_id,a.offrande);
    off.addEventListener("click", () => copierOffrande(gameText.item(a.item_id,a.offrande)));
    ligneOff.append(off);
    corps.append(ligneOff,panierCommun.action([{id:a.item_id,nom:a.offrande,quantite:a.quantite}]));
    if (almaJour === 0) {
      // La checklist du jour affiche l'offrande à côté de la tâche « Almanax ».
      window.__offrandeDuJour = a.quantite + " × " + gameText.item(a.item_id,a.offrande);
      window.dispatchEvent(new CustomEvent("almanax-du-jour", { detail: window.__offrandeDuJour }));
    }
    if (a.bonus) {
      const b = document.createElement("div");
      b.className = "alma-bonus";
      b.textContent = (gameText.en?"Bonus · ":"Bonus : ") + a.bonus;
      corps.append(b);
    }
    if (a.kamas) {
      const k = document.createElement("div");
      k.className = "alma-kamas";
      k.textContent = (gameText.en?"Reward · ":"Récompense : ") + a.kamas.toLocaleString(gameText.en?"en-US":"fr-FR") + " kamas";
      corps.append(k);
    }
  } catch (e) {
    corps.textContent = "Almanax indisponible (vérifie ta connexion).";
  }
}

demarrer();
