// Tests de l'interface de Kompagnon dans Chrome, avec un faux cœur (stub.js).
let chromium;
try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const fs = require("fs");
const path = require("path");

const UI = path.join(__dirname, "..", "..", "ui");
const CAPT = path.join(__dirname, "captures");
fs.mkdirSync(CAPT, { recursive: true });
const dofus = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "src-tauri", "src", "dofus_connus.json"), "utf8")).dofus;
const evenements = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "src-tauri", "src", "evenements.json"), "utf8")).evenements;
const stub = fs.readFileSync(path.join(__dirname, "stub.js"), "utf8");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";

let echecs = 0, reussis = 0;
function verifier(cond, texte) {
  if (cond) { reussis++; console.log("  ✓ " + texte); }
  else { echecs++; console.log("  ✗ " + texte); }
}

async function ouvrir(navigateur, page_, taille, init) {
  const contexte = await navigateur.newContext({ viewport: taille, locale: "fr-FR" });
  const page = await contexte.newPage();
  if (init) await page.addInitScript({ content: init });
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") erreurs.push("console: " + m.text()); });
  // Rubriques repliables (0.59.9) : toutes ouvertes pour les tests, sauf test dédié.
  await page.addInitScript({ content: "if (!localStorage.getItem('rubriques-ouvertes')) localStorage.setItem('rubriques-ouvertes', '\"*\"');" });
  await page.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus, evenements })});` });
  await page.goto("file://" + path.join(UI, page_));
  await page.waitForTimeout(400);
  return { page, erreurs, contexte };
}
// Anciens noms d'onglets (0.51) → onglets de la 0.55 (Carte, Quêtes, Donjons, Équipe, Outils).
const ANCIENS_ONGLETS = { team: "equipe", combat: "donjons", journee: "quetes" };
const onglet = (page, nom) => page.click(`.onglet[data-onglet="${ANCIENS_ONGLETS[nom] || nom}"]`);
const appels = (page, cmd) => page.evaluate((c) => window.__appels.filter((a) => a[0] === c).map((a) => a[1]), cmd);

(async () => {
  const navigateur = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });

  // ---------- Fenêtre principale ----------
  console.log("Fenêtre principale");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 });
    await page.waitForTimeout(600);
    verifier((await page.textContent("#etat-appli")).includes("Prêt"), "état « Prêt »");
    verifier((await page.textContent("#version")) === "v0.61.0", "version affichée v0.61.0");
    const team = await page.textContent("#team");
    verifier(team.includes("Cra") && team.includes("Eni") && team.includes("Enu"), "team affichée (Cra, Eni, Enu)");
    verifier((await page.textContent("#almanax")).includes("7 × Plume de Tofu"), "almanax du jour affiché");
    // Onglets (0.55) : Carte, Quêtes, Donjons, Équipe, Outils ; Carte par défaut.
    verifier((await page.locator(".onglet").count()) === 6, "6 onglets en haut");
    const nomsOnglets = await page.$$eval(".onglet", (l) => l.map((b) => b.querySelector("span:not(.onglet-ico):not(.pastille)").textContent.trim()));
    verifier(nomsOnglets.join() === "Carte,Quêtes,Donjons,Équipe,Outils,Réglages", "onglets Carte / Quêtes / Donjons / Équipe / Outils / Réglages : " + nomsOnglets.join(" "));
    verifier(await page.isVisible("#section-carte") && await page.isVisible("#guide-visible") && !(await page.isVisible("#team")) && !(await page.isVisible("#section-minuteurs")), "onglet Carte ouvert par défaut (mini-map + fenêtres en jeu), le reste caché");
    await page.waitForTimeout(250); await page.screenshot({ path: CAPT + "/19-onglet-carte.png" });
    await onglet(page, "quetes");
    verifier(await page.isVisible("#section-quetes") && await page.isVisible("#section-almanax") && await page.isVisible("#section-checklist") && !(await page.isVisible("#team")), "onglet Quêtes : guide, chasse, Almanax + checklist");
    verifier(await page.evaluate(() => localStorage.getItem("onglet-principal")) === "quetes", "onglet choisi retenu");
    verifier(await page.getAttribute('.onglet[data-onglet="quetes"]', "aria-selected") === "true", "onglet actif marqué");
    verifier(await page.$eval("#ouvrir-guide", (b) => b.classList.contains("actif")), "bouton Guide allumé : le guide est ouvert");
    await page.click("#ouvrir-chasse");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "afficher_chasse")).pop()) === JSON.stringify({ visible: true }) && await page.$eval("#ouvrir-chasse", (b) => b.classList.contains("actif")), "bouton Chasse au trésor → ouvre la chasse par-dessus le jeu");
    await page.click("#ouvrir-chasse");
    await page.waitForTimeout(100);
    // La Source (0.57) : les 9 quêtes dans l'ordre, progression par perso d'après le guide.
    await page.evaluate(async () => {
      await window.__TAURI__.core.invoke("ecrire_progression", { progression: { Cra: { terminees: [2551, 2552], quete: { id: 2568, nom: "La fureur de la protectrice" }, faits: [], historique: [] } } });
      await window.__laSource.rafraichir();
    });
    const lignesSource = await page.$$eval("#source-tableau tr", (l) => l.map((t) => t.textContent));
    verifier(lignesSource.length === 10 && lignesSource[1].includes("1. Open Source") && lignesSource[9].includes("9. Le nouveau gardien"), "La Source : 9 quêtes dans l'ordre");
    verifier(lignesSource[0].includes("Cra") && lignesSource[1].includes("✔") && lignesSource[3].includes("▶"), "progression du perso : ✔ terminées, ▶ en cours");
    verifier((await page.textContent("#source-resume")).includes("Cra : 2/9 · prochaine : La fureur de la protectrice") && (await page.textContent("#source-succes")).includes("Dofus de la Source"), "résumé : 2/9, prochaine quête, succès → Dofus de la Source");
    await page.click("#source-tableau button:has-text('Le nouveau gardien')");
    await page.waitForTimeout(100);
    verifier((await page.evaluate(() => JSON.parse(localStorage.getItem("guide-ouvrir-quete")))).id === 2574, "clic sur une quête de La Source → ouverte dans le guide");
    await page.locator("#section-la-source").screenshot({ path: CAPT + "/31-la-source.png" });
    // Guide des Dofus (0.60) : toutes les séries, la première quête bien en vue.
    await page.evaluate(async () => {
      await window.__TAURI__.core.invoke("ecrire_progression", { progression: { Cra: { terminees: [2192, 2193, 2194, 2195, 1462, 1463], quete: { id: 1464, nom: "Qui botte le cul des Culs Bottés ?" }, faits: [], historique: [] } } });
      await window.__guideDofus.rafraichir();
    });
    const cartesDofus = await page.$$eval(".dofus-carte", (l) => l.map((c) => c.dataset.serie));
    verifier(cartesDofus.length >= 9 && ["intro", "ocre", "emeraude", "pourpre", "turquoise", "ebene", "ivoire", "elementaires", "vulbis"].every((k) => cartesDofus.includes(k)), "Guide des Dofus : toutes les séries (Ocre, Émeraude, Pourpre, Turquoise, Ébène, Ivoire, Élémentaires, Vulbis…) → " + cartesDofus.join());
    verifier((await page.textContent('.dofus-carte[data-serie="intro"] .dofus-compte')).includes("terminé"), "série d'introduction terminée → ✔");
    verifier((await page.textContent('.dofus-carte[data-serie="emeraude"] .dofus-suivante')).includes("Qui botte le cul des Culs Bottés ?") && (await page.textContent('.dofus-carte[data-serie="emeraude"] .dofus-compte')).includes("1 / 8"), "Émeraude : 1/8, prochaine quête en vue");
    verifier((await page.textContent('.dofus-carte[data-serie="pourpre"] .dofus-suivante')).includes("Première quête") && (await page.textContent('.dofus-carte[data-serie="pourpre"] .dofus-suivante')).includes("Le livre des Taures"), "Pourpre : « Première quête : Le livre des Taures »");
    await page.click('.dofus-carte[data-serie="pourpre"] .dofus-suivante');
    await page.waitForTimeout(100);
    verifier((await page.evaluate(() => JSON.parse(localStorage.getItem("guide-ouvrir-quete")))).id === 1521, "clic → la quête est ouverte dans le guide");
    await page.evaluate(async () => {
      await window.__TAURI__.core.invoke("ecrire_progression", { progression: {} });
      await window.__guideDofus.rafraichir();
    });
    verifier((await page.textContent('.dofus-carte[data-serie="intro"] .dofus-suivante')).includes("Le réceptacle des Dofus"), "perso neuf : la toute première quête est « Le réceptacle des Dofus »");
    await page.locator("#section-dofus").screenshot({ path: CAPT + "/42-guide-dofus.png" });
    // Forgemagie (0.60) : vrai équipement, prochaine rune conseillée, simulateur.
    await onglet(page, "outils");
    await page.fill("#fm-recherche", "bouftou");
    await page.waitForSelector(".fm-resultat", { timeout: 3000 }).catch(() => {});
    await page.click(".fm-resultat");
    await page.waitForSelector(".fm-ligne", { timeout: 3000 }).catch(() => {});
    verifier((await page.$$(".fm-ligne")).length === 5 && (await page.textContent(".fm-tete")).includes("Coiffe du Bouftou"), "Forgemagie : l'équipement choisi et ses 5 lignes (jets DofusDB)");
    verifier((await page.textContent(".fm-etape")).includes("% Critique") && (await page.textContent(".fm-etape")).includes("Cri"), "assistant : la ligne la plus lourde d'abord (Cri) → " + (await page.textContent(".fm-etape")));
    verifier((await page.$$(".fm-chance")).length === 3 && (await page.textContent(".fm-chances")).includes("%"), "chances estimées affichées (critique / neutre / échec)");
    const runesVi = await page.$$eval(".fm-ligne:has-text('Vitalité') .fm-rune", (l) => l.map((b) => b.textContent));
    verifier(runesVi.join() === "Vi,Pa Vi,Ra Vi", "runes de la Vitalité : Vi, Pa Vi, Ra Vi → " + runesVi.join());
    verifier((await page.$$(".fm-ligne.malus .fm-rune")).length === 0, "malus : pas de rune proposée");
    await page.click(".fm-mode button:has-text('Simulateur')");
    await page.evaluate(() => { for (let i = 0; i < 6; i++) window.__forgemagie.passer(118, 0); });
    verifier((await page.$$(".fm-historique li")).length === 6, "simulateur : chaque rune passée est notée dans l'historique");
    await page.click(".fm-exos button:has-text('PA')");
    verifier((await page.$$(".fm-ligne.exo")).length === 1, "exo PA ajouté en ligne pointillée");
    await page.click(".fm-actions button:has-text('Jet parfait')");
    verifier((await page.$$(".fm-ligne.exo")).length === 0 && (await page.inputValue(".fm-ligne:has-text('Force') input")) === "20", "jet parfait : toutes les lignes au max");
    await page.locator("#section-forgemagie").screenshot({ path: CAPT + "/43-forgemagie.png" });
    // Métiers 1 → 200 (0.60) : quoi faire à son niveau, parcours complet.
    await page.selectOption("#metier-choix", "28");
    await page.fill("#metier-niveau", "25");
    await page.evaluate(() => window.__metiers.afficher());
    await page.waitForSelector(".metier-recette", { timeout: 3000 }).catch(() => {});
    verifier((await page.textContent(".metier-maintenant")).includes("Pain aux Céréales") && (await page.textContent(".metier-phrase")).includes("jusqu'au niveau 40"), "Métiers : au niveau 25, la recette de niveau 20 jusqu'au niveau 40");
    verifier((await page.textContent(".metier-maintenant")).includes("Orge") && (await page.textContent(".metier-maintenant")).includes("prochaine : Seigle au niveau 40"), "Métiers : ressource à récolter et la prochaine");
    verifier((await page.$$(".metier-parcours")).length === 2 && (await page.textContent(".metier-parcours li.courant")).includes("20"), "Métiers : parcours complet, palier actuel surligné");
    await page.fill("#metier-niveau", "1");
    await page.evaluate(() => window.__metiers.afficher());
    verifier(await page.locator(".metier-recette.principale").count() === 0, "aucun classement économique sans prix");
    await page.fill("#metier-niveau", "25");
    await page.evaluate(() => window.__metiers.afficher());
    await page.locator("#section-metiers").screenshot({ path: CAPT + "/44-metiers.png" });
    await onglet(page, "quetes");
    // Vue Écart (0.57) : quêtes faites par un perso mais pas par l'autre.
    await page.evaluate(async () => {
      await window.__TAURI__.core.invoke("ecrire_progression", { progression: {
        Cra: { terminees: [2551, 2552, 10], quete: { id: 2568, nom: "La fureur de la protectrice" }, etape: 1, faits: [], historique: [] },
        Eni: { terminees: [2551], faits: [], historique: [] } } });
      await window.__ecart.rafraichir();
    });
    await page.waitForTimeout(150);
    const ecart = await page.textContent("#ecart");
    verifier(ecart.includes("Cra · 3 quêtes terminées 🏆") && ecart.includes("en cours : La fureur de la protectrice (étape 2)"), "écart : quêtes faites et quête en cours par perso");
    verifier(ecart.includes("À rattraper : 2 quêtes") && ecart.includes("Quête 10 · faite par Cra") && ecart.includes("À jour : rien à rattraper"), "écart : quêtes à rattraper pour Eni, Cra à jour");
    await page.locator("#section-ecart").screenshot({ path: CAPT + "/32-ecart.png" });
    await page.evaluate(() => window.__TAURI__.core.invoke("ecrire_progression", { progression: {} }));
    // Almanax de la semaine : un seul appel, 7 lignes, copie de la liste.
    await page.click(".alma-onglet:has-text('7 jours')");
    await page.waitForTimeout(150);
    verifier((await page.textContent("#titre-almanax")) === "Almanax de la semaine", "titre « Almanax de la semaine »");
    verifier((await page.locator(".alma-jour").count()) === 7, "7 jours affichés");
    verifier((await page.textContent(".alma-jour.aujourdhui .alma-date")) === "Auj.", "aujourd'hui mis en avant");
    verifier((await page.textContent(".alma-semaine")).includes("7 × Cuir de Larve"), "offrande du 6e jour affichée");
    verifier((await appels(page, "almanax_semaine")).length === 1, "un seul appel pour la semaine");
    const largeur = await page.evaluate(() => { const z = document.querySelector(".alma-semaine"); return z.scrollWidth <= z.clientWidth; });
    verifier(largeur, "les longs bonus ne débordent pas");
    await page.setViewportSize({ width: 800, height: 1400 });
    await page.locator("#section-almanax").screenshot({ path: CAPT + "/1b-almanax-semaine.png" });
    await page.setViewportSize({ width: 800, height: 740 });
    await page.click(".alma-jour >> nth=2 >> .alma-offrande");
    await page.click(".alma-pied button");
    const copies = await appels(page, "copier");
    verifier(copies[copies.length - 2].texte === "Bave de Bouftou", "clic sur une offrande = copie de son nom");
    verifier(copies[copies.length - 1].texte.split("\n").length === 7 && copies[copies.length - 1].texte.includes("× Plume de Tofu"), "copie de la liste des 7 offrandes");
    verifier(await page.evaluate(() => localStorage.getItem("alma-onglet")) === "semaine", "onglet semaine retenu");
    await page.click(".alma-onglet:has-text('Aujourd')");
    await page.waitForTimeout(100);
    verifier((await page.textContent("#titre-almanax")) === "Almanax du jour", "retour à l'almanax du jour");
    await page.waitForTimeout(250); await page.screenshot({ path: CAPT + "/19-onglet-quetes.png" });
    await page.keyboard.press("Control+3");
    verifier(await page.isVisible("#focus-auto") && await page.isVisible("#annonce-tour") && await page.isVisible("#section-donjons") && !(await page.isVisible("#section-almanax")), "Ctrl+3 → onglet Donjons (combat + fiches)");
    await page.waitForTimeout(250); await page.screenshot({ path: CAPT + "/19-onglet-donjons.png" });
    await page.keyboard.press("Control+4");
    verifier(await page.isVisible("#team") && await page.isVisible("#section-gardien") && await page.isVisible("#temps-jeu"), "Ctrl+4 → onglet Équipe (team, gardien, temps de jeu)");
    await page.waitForTimeout(250); await page.screenshot({ path: CAPT + "/19-onglet-equipe.png" });
    await page.keyboard.press("Control+5");
    verifier(await page.isVisible("#section-minuteurs") && await page.isVisible("#section-calculateurs") && await page.isVisible("#ecran-envoyer") && !(await page.isVisible("#section-mixeur")), "Ctrl+5 → onglet Outils (minuteurs, calculateurs, second écran)");
    await page.waitForTimeout(250); await page.screenshot({ path: CAPT + "/19-onglet-outils.png" });
    await page.keyboard.press("Control+6");
    verifier(await page.isVisible("#section-mixeur") && await page.isVisible("#r-suivant") && await page.isVisible("#taille-jeu") && await page.isVisible("#barre-repli") && await page.isVisible("#ouvrir-dossier") && !(await page.isVisible("#section-minuteurs")), "Ctrl+6 → onglet Réglages (son, raccourcis, affichage, barre, dépannage)");
    verifier((await page.textContent("#section-credits")).includes("LPNC-IA 1.0"), "crédits : attribution DofusDB (LPNC-IA 1.0)");
    await page.waitForTimeout(250); await page.screenshot({ path: CAPT + "/19-onglet-reglages.png" });
    await page.evaluate(() => window.choisirOnglet("team"));
    verifier(await page.isVisible("#team"), "ancien onglet retenu (« team ») → rubrique Équipe");
    await onglet(page, "reglages");
    verifier(await page.isVisible("#enregistrer"), "« Enregistrer et activer » visible sur tous les onglets");
    verifier(await page.isVisible("#banniere-maj"), "bandeau de mise à jour visible");
    verifier((await page.textContent("#banniere-maj")).includes("0.37"), "bandeau annonce la 0.37");
    verifier(await page.isVisible("#banniere-maj button:has-text('Installer maintenant')"), "bouton « Installer maintenant »");
    verifier((await appels(page, "vient_d_etre_mis_a_jour")).length === 1, "demande au démarrage si on sort d'une mise à jour");
    verifier(!(await page.isVisible("#banniere-maj .maj-notes")), "bandeau compact : les notes restent repliées");
    verifier(await page.isVisible("#quoi-de-neuf .neuf-point"), "point doré sur « Quoi de neuf » tant que pas vu");
    await page.click("#quoi-de-neuf");
    const neuf = await page.textContent("#panneau-neuf");
    verifier(neuf.includes("Version 0.33") && neuf.includes("vraie base de chasse"), "« Quoi de neuf » montre la 0.33");
    verifier(await page.isVisible("#panneau-neuf .neuf-num:has-text('Version 0.61')") && !(await page.isVisible("#panneau-neuf .neuf-num:has-text('Version 0.33')")), "seule la dernière version est dépliée, les anciennes repliées");
    const posNeuf = await page.evaluate(() => getComputedStyle(document.getElementById("panneau-neuf")).position);
    verifier(posNeuf === "absolute", "« Quoi de neuf » flotte par-dessus (ne pousse plus la fenêtre)");
    verifier(!(await page.isVisible("#quoi-de-neuf .neuf-point")), "point doré retiré une fois vu");
    await page.screenshot({ path: CAPT + "/1-principale-quoi-de-neuf.png" });
    await page.click("h1");
    verifier(!(await page.isVisible("#panneau-neuf")), "clic à côté : « Quoi de neuf » se ferme");
    await page.click("#quoi-de-neuf");
    await page.click("#panneau-neuf button.lien");
    verifier(!(await page.isVisible("#panneau-neuf")), "« Fermer » referme le panneau");
    // Bouton ✕ : pop-up « Réduire / Quitter » (le cœur envoie demander-fermeture).
    verifier(!(await page.isVisible("#fermeture-fond")), "pop-up de fermeture caché au départ");
    verifier(await page.inputValue("#fermeture") === "demander", "réglage Fermeture : « Me demander » par défaut");
    await page.evaluate(() => window.__declencher("demander-fermeture", null));
    verifier(await page.isVisible("#fermeture-fond") && await page.isVisible("#fermeture-reduire") && await page.isVisible("#fermeture-quitter"), "✕ → pop-up Réduire / Quitter");
    verifier(!(await page.isChecked("#fermeture-retenir")), "« Se souvenir de mon choix » décoché par défaut");
    verifier(await page.evaluate(() => document.activeElement.id) === "fermeture-reduire", "« Réduire » a le focus (Entrée = réduire)");
    await page.waitForTimeout(200); await page.screenshot({ path: CAPT + "/21-fermeture.png" });
    await page.keyboard.press("Escape");
    verifier(!(await page.isVisible("#fermeture-fond")) && (await appels(page, "choix_fermeture")).length === 0, "Échap annule : rien ne se ferme");
    await page.evaluate(() => window.__declencher("demander-fermeture", null));
    await page.mouse.click(5, 5);
    verifier(!(await page.isVisible("#fermeture-fond")) && (await appels(page, "choix_fermeture")).length === 0, "clic à côté annule");
    await page.evaluate(() => window.__declencher("demander-fermeture", null));
    await page.click("#fermeture-reduire");
    verifier(JSON.stringify(await appels(page, "choix_fermeture")) === JSON.stringify([{ choix: "reduire", retenir: false }]), "Réduire → choix_fermeture(reduire, sans retenir)");
    verifier(!(await page.isVisible("#fermeture-fond")), "pop-up refermé après le choix");
    await page.evaluate(() => window.__declencher("demander-fermeture", null));
    await page.check("#fermeture-retenir");
    await page.click("#fermeture-quitter");
    const choixF = await appels(page, "choix_fermeture");
    verifier(JSON.stringify(choixF[1]) === JSON.stringify({ choix: "quitter", retenir: true }), "Quitter + Se souvenir → choix_fermeture(quitter, retenu)");
    verifier(await page.inputValue("#fermeture") === "quitter", "choix retenu reporté dans Réglages → Fermeture");
    await onglet(page, "reglages");
    await page.selectOption("#fermeture", "demander");
    verifier(JSON.stringify((await appels(page, "reglage_fermeture")).pop()) === JSON.stringify({ choix: "demander" }), "Réglages → « Me demander » remet le pop-up");
    await onglet(page, "team");
    // Mixeur de son (0.54.1) : remplace « son seulement sur le perso actif ».
    await onglet(page, "reglages");
    verifier(!(await page.$("#son-actif")), "l'ancienne case « son seulement sur le perso actif » a disparu");
    verifier(await page.isChecked("#mixeur-actif"), "mixeur activé par défaut");
    verifier((await page.textContent("#mixeur-niveau-valeur")).trim() === "15 %" && (await page.inputValue("#mixeur-niveau")) === "15", "volume en arrière-plan : 15 % par défaut");
    verifier((await page.getAttribute("#mixeur-niveau", "max")) === "50" && (await page.getAttribute("#mixeur-niveau", "min")) === "0", "plage 0-50 %");
    verifier((await page.textContent("#mixeur-fondu-valeur")).trim() === "200 ms" && (await page.getAttribute("#mixeur-fondu", "min")) === "150" && (await page.getAttribute("#mixeur-fondu", "max")) === "250", "fondu 200 ms, réglable de 150 à 250 ms");
    await page.waitForTimeout(1200);
    const lignesMix = await page.$$eval("#mixeur-persos .mixeur-ligne", (l) => l.map((e) => e.dataset.perso));
    verifier(lignesMix.join() === "Cra,Eni,Enu", "une ligne de volume par perso connecté : " + lignesMix.join());
    verifier(await page.$eval('#mixeur-persos .mixeur-ligne[data-perso="Cra"]', (e) => e.classList.contains("devant") && e.textContent.includes("🔊")), "le perso devant est mis en avant (🔊)");
    verifier((await page.$eval('#mixeur-persos .mixeur-ligne[data-perso="Eni"] .mixeur-jauge > span', (e) => e.style.width)) === "15%", "jauge d'Eni à 15 %");
    verifier(await page.$eval('#mixeur-persos .mixeur-ligne[data-perso="Enu"] input[type=checkbox]', (e) => e.checked), "profil d'Enu repris : « Toujours entendre » coché");
    verifier(await page.$eval('#mixeur-persos .mixeur-ligne[data-perso="Enu"] select', (e) => e.disabled), "niveau d'Enu grisé quand il est toujours entendu");
    await page.screenshot({ path: CAPT + "/24-mixeur.png", fullPage: false });
    await page.locator("#section-mixeur").screenshot({ path: CAPT + "/24-mixeur-section.png" });
    await page.fill("#mixeur-niveau", "30");
    await page.dispatchEvent("#mixeur-niveau", "change");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "reglage_mixeur")).pop()) === JSON.stringify({ actif: true, niveau: 30, fonduMs: 200 }), "curseur à 30 % → reglage_mixeur tout de suite");
    verifier((await page.textContent("#mixeur-niveau-valeur")).trim() === "30 %", "valeur affichée 30 %");
    verifier((await page.$eval('#mixeur-persos .mixeur-ligne[data-perso="Cra"] select option', (o) => o.textContent)) === "Général (30 %)", "le menu des persos suit le réglage général");
    await page.selectOption('#mixeur-persos .mixeur-ligne[data-perso="Eni"] select', "0");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "reglage_mixeur_perso")).pop()) === JSON.stringify({ nom: "Eni", jamaisBaisser: false, niveau: 0 }), "profil d'Eni : muet en arrière-plan");
    await page.click('#mixeur-persos .mixeur-ligne[data-perso="Enu"] input[type=checkbox]');
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "reglage_mixeur_perso")).pop()) === JSON.stringify({ nom: "Enu", jamaisBaisser: false, niveau: null }), "décocher « Toujours entendre » d'Enu → profil retiré");
    await page.fill("#mixeur-fondu", "250");
    await page.dispatchEvent("#mixeur-fondu", "change");
    await page.waitForTimeout(150);
    verifier((await appels(page, "reglage_mixeur")).pop().fonduMs === 250, "fondu réglé à 250 ms");
    await page.click("#mixeur-pause");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "pause_mixeur")).pop()) === JSON.stringify({ pause: true }) && (await page.textContent("#mixeur-pause")).includes("Reprendre"), "⏸ Pause → pause_mixeur(true), bouton « Reprendre »");
    await page.evaluate(() => window.__declencher("mixeur-pause", false));
    await page.waitForFunction(() => document.getElementById("mixeur-pause").textContent.includes("Pause"), null, { timeout: 3000 }).catch(() => {});
    verifier((await page.textContent("#mixeur-pause")).includes("Pause"), "reprise depuis l'icône près de l'horloge → bouton revenu à « Pause »");
    await page.click("#mixeur-actif");
    await page.waitForTimeout(150);
    verifier((await appels(page, "reglage_mixeur")).pop().actif === false && (await page.textContent("#message")).includes("coupé"), "décocher le mixeur → reglage_mixeur(actif false) + message");
    await page.click("#mixeur-actif");
    await page.waitForTimeout(150);
    // Barre flottante et fenêtres en jeu (onglet Outils, section Affichage).
    const lignes = await page.$$eval("#barre-boutons li", (l) => l.map((x) => x.dataset.bouton + (x.querySelector("input").checked ? "+" : "-")));
    verifier(JSON.stringify(lignes) === JSON.stringify(["carte+", "quetes+", "chasse+", "pl+", "son+", "kompagnon+", "vignettes-"]), "boutons de la barre : 6 gardés, vignettes en option → " + JSON.stringify(lignes));
    await page.click("#barre-boutons li[data-bouton='son'] .haut");
    await page.waitForTimeout(120);
    verifier(JSON.stringify((await appels(page, "reglage_barre_options")).pop().boutons) === JSON.stringify(["carte", "quetes", "chasse", "son", "pl", "kompagnon"]), "▲ sur Son → monte d'un cran");
    await page.click("#barre-boutons li[data-bouton='vignettes'] input");
    await page.waitForTimeout(120);
    verifier((await appels(page, "reglage_barre_options")).pop().boutons.slice(-1)[0] === "vignettes", "cocher Vignettes → ajouté au bout de la barre");
    await page.selectOption("#barre-repli", "10");
    await page.waitForTimeout(120);
    verifier((await appels(page, "reglage_barre_options")).pop().repliS === 10, "repli automatique après 10 s");
    await page.click("#overlay-compact");
    await page.waitForTimeout(120);
    verifier(JSON.stringify((await appels(page, "reglage_overlay")).pop()) === JSON.stringify({ compact: true, opacite: 100 }), "overlay compact coché → reglage_overlay");
    await page.click("#overlay-clic");
    await page.waitForTimeout(120);
    verifier(JSON.stringify((await appels(page, "reglage_clic_travers")).pop()) === JSON.stringify({ actif: true }), "clic à travers coché → reglage_clic_travers(true)");
    verifier(await page.$eval("#r-clic-travers", (r) => r.value.includes("J")), "touche du clic à travers affichée (Ctrl + Shift + J)");
    await page.locator("#section-affichage").screenshot({ path: CAPT + "/26-reglages-barre.png" });
    await page.click("#overlay-clic");
    await page.waitForTimeout(80);
    await page.click("#ancienne-interface");
    await page.waitForTimeout(120);
    verifier(await page.evaluate(() => Array.from(document.querySelectorAll(".panneau[data-panneau]")).every((p) => p.offsetParent !== null)), "ancienne interface : toutes les rubriques sur une page");
    await page.click("#ancienne-interface");
    await page.waitForTimeout(120);
    verifier(await page.evaluate(() => Array.from(document.querySelectorAll(".panneau[data-panneau]")).filter((p) => p.offsetParent !== null).length === 1), "décochée : retour aux onglets");
    verifier((await page.inputValue("#donjon-detection")) === "suggerer", "détection de donjon : « Suggérer » par défaut");
    await page.selectOption("#donjon-detection", "auto");
    await page.waitForTimeout(80);
    verifier(JSON.stringify(await appels(page, "reglage_donjon_detection")) === JSON.stringify([{ mode: "auto" }]), "détection de donjon réglée sur « auto »");
    await page.selectOption("#donjon-detection", "suggerer");
    // Fiches de donjon (0.56) : liste chargée à l'ouverture de l'onglet, recherche, fiche.
    await onglet(page, "donjons");
    // Bestiaire (0.56.8) : familles groupées, liste, fiche, zone → /travel, butin → nom copié.
    await page.waitForFunction(() => document.querySelectorAll("#bestiaire-famille option").length > 1, null, { timeout: 5000 }).catch(() => {});
    const groupes = await page.$$eval("#bestiaire-famille optgroup", (l) => l.map((g) => g.label));
    verifier(groupes.includes("Créatures de la Source") && groupes.includes("Créatures d'Amakna"), "bestiaire : familles groupées (dont Créatures de la Source)");
    await page.selectOption("#bestiaire-famille", "2");
    await page.waitForFunction(() => document.querySelectorAll("#bestiaire-liste li[data-id]").length === 2, null, { timeout: 3000 }).catch(() => {});
    verifier((await page.textContent("#bestiaire-liste")).includes("👑 Chef Bandit"), "famille choisie : ses monstres, boss marqué 👑");
    await page.click("#bestiaire-liste li[data-id='119']");
    await page.waitForFunction(() => document.getElementById("bestiaire-fiche").textContent.includes("Faiblesse"), null, { timeout: 3000 }).catch(() => {});
    const ficheM = await page.textContent("#bestiaire-fiche");
    verifier(ficheM.includes("Niv. 60-64") && ficheM.includes("800-1") && ficheM.includes("Faiblesse : 🔴 Feu") && ficheM.includes("Bourse du Bandit") && ficheM.includes("20-30 %"), "fiche monstre : niveaux, PV, faiblesse, butins et taux");
    await page.click("#bestiaire-fiche button:has-text('Plaine des Bouftous')");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "copier")).pop()) === JSON.stringify({ texte: "/travel 4,-20" }), "zone du monstre → /travel copié");
    await page.fill("#bestiaire-cherche", "ombr");
    await page.waitForFunction(() => document.getElementById("bestiaire-liste").textContent.includes("Ombrâme Errante"), null, { timeout: 3000 }).catch(() => {});
    verifier((await page.textContent("#bestiaire-liste")).includes("Ombrâme Errante"), "recherche par nom dans le bestiaire");
    await page.locator("#section-bestiaire").screenshot({ path: CAPT + "/30-bestiaire.png" });
    await page.waitForTimeout(200);
    verifier((await page.$$("#donjons-liste li[data-id]")).length === 5, "onglet Donjons : 5 donjons listés");
    await page.waitForFunction(() => [...document.querySelectorAll("#donjons-liste img.dj-porte")].filter(i => i.naturalWidth).length === 5, null, {timeout: 3000});
    await page.fill("#donjons-cherche", "tiama");
    verifier((await page.$$("#donjons-liste li[data-id]")).length === 1 && !!await page.$("#donjons-liste li[data-id='220']"), "galerie : recherche par boss de La Source");
    await page.fill("#donjons-cherche", "");
    verifier((await page.textContent("#donjons-liste li[data-id='1']")).includes("✍"), "liste : ✍ sur les donjons avec stratégie rédigée");
    await page.selectOption("#donjons-mode", "aventure");
    verifier(JSON.stringify(await page.$$eval("#donjons-liste li[data-id]", (l) => l.map((x) => x.dataset.id))) === JSON.stringify(["211"]), "filtre Mode Aventure");
    await page.selectOption("#donjons-mode", "redige");
    verifier(JSON.stringify(await page.$$eval("#donjons-liste li[data-id]", (l) => l.map((x) => x.dataset.id))) === JSON.stringify(["1", "211"]), "filtre « avec stratégie rédigée »");
    await page.click("#donjons-liste li[data-id='211']");
    await page.waitForTimeout(200);
    verifier((await page.textContent("#donjon-fiche")).includes("Mode Aventure : monstres au niveau"), "fiche Aventure : explication du mode");
    await page.selectOption("#donjons-mode", "");
    await page.fill("#donjons-cherche", "140");
    await page.waitForTimeout(80);
    verifier(JSON.stringify(await page.$$eval("#donjons-liste li[data-id] .nom", (l) => l.map((x) => x.textContent))) === JSON.stringify(["Antre du Kralamoure Géant"]), "recherche par niveau (140 ± 10)");
    await page.fill("#donjons-cherche", "bouftou");
    await page.waitForTimeout(80);
    await page.click("#donjons-liste li[data-id='1']");
    await page.waitForTimeout(200);
    const blocs = await page.$$eval("#donjon-fiche .df-bloc h3", (l) => l.map((h) => h.textContent));
    verifier(blocs[0].includes("Stratégie") && blocs[1].includes("Défis") && blocs[2].includes("Bouftou Royal"), "fiche : stratégie d'abord, puis défis, puis boss → " + JSON.stringify(blocs));
    verifier((await page.textContent("#donjon-fiche .df-boss")).includes("Faiblesse : 🟢 Air"), "faiblesse du boss affichée (air)");
    await page.click("#donjon-fiche .df-signaler button");
    await page.fill("#donjon-fiche .df-signaler textarea", "Le boss a changé");
    await page.click("#donjon-fiche .df-signaler button:has-text('Envoyer')");
    await page.waitForTimeout(100);
    verifier(await page.evaluate(() => (window.__avis || []).some((x) => x.genre === "donjon" && x.donjon === "Cour du Bouftou Royal" && x.texte === "Le boss a changé")), "fiche de donjon : erreur signalée avec le nom du donjon");
    // Fiche remplie toute seule (0.59.3) : stratégie, défis avec conseil, sorts, monstres.
    const strategie = await page.textContent("#donjon-fiche .df-strategie");
    verifier(strategie.includes("Tuer les Boufton d'abord") && strategie.includes("Éléments à jouer : air"), "stratégie remplie toute seule (rédigée + données du jeu)");
    verifier((await page.textContent("#donjon-fiche .df-succes")).includes("Prudent : Les combattants alliés") && (await page.textContent("#donjon-fiche .df-conseil")).includes("📍 Ne finis jamais ton tour au contact"), "défi : condition du jeu + conseil de placement");
    verifier((await page.textContent("#donjon-fiche .df-boss")).includes("ne peut pas être poussé") && (await page.textContent("#donjon-fiche .df-sorts")).includes("Bouftonade"), "boss : particularités et sorts");
    verifier((await page.textContent("#donjon-fiche .df-monstres")).includes("Boufton blanc · niv. 6 · 40 PV") && (await page.textContent("#donjon-fiche .df-monstres")).includes("invoque"), "monstres : niveau, PV, faiblesse, particularités");
    verifier(!(await page.isVisible("#donjon-fiche textarea[data-champ='resume']")), "mes notes perso repliées (rien à remplir)");
    await page.click("#donjon-fiche .df-notes summary");
    await page.fill("#donjon-fiche textarea[data-champ='resume']", "Tank devant, on tape air.");
    verifier(await page.evaluate(() => JSON.parse(localStorage.getItem("donjon-strategies"))["1"].resume) === "Tank devant, on tape air.", "ma stratégie est gardée sur le PC");
    // Plan des salles et note de placement (facultatifs).
    await page.click("#donjon-fiche .df-plan summary");
    verifier((await page.$$("#donjon-fiche .df-salles input")).length === 5, "plan des salles : une ligne par salle (5)");
    await page.fill("#donjon-fiche .df-salles input[data-salle='5']", "Boss : on le pousse dans le coin.");
    await page.click("#donjon-fiche .df-succes li:nth-child(2) .df-placement-btn");
    await page.fill("#donjon-fiche .df-placement[data-defi='658']", "Le Cra tape en premier depuis la ligne du fond.");
    const strat = await page.evaluate(() => JSON.parse(localStorage.getItem("donjon-strategies"))["1"]);
    verifier(strat["salle-5"] === "Boss : on le pousse dans le coin." && strat["placement-658"] === "Le Cra tape en premier depuis la ligne du fond.", "salle 5 et note du défi gardées sur le PC");
    await page.click("#donjon-fiche .df-travel");
    await page.waitForTimeout(80);
    verifier(await page.evaluate(() => window.__copie) === "/travel -4,-2", "entrée du donjon : /travel copié");
    // Parcours d'une soirée (0.57).
    verifier(await page.$eval("#soiree", (d) => d.hidden), "soirée vide : bloc caché");
    await page.click("#donjon-fiche .df-soiree");
    await page.waitForTimeout(150);
    verifier(!(await page.$eval("#soiree", (d) => d.hidden)) && (await page.textContent("#soiree-compte")) === "(1/3)", "🌙 donjon ajouté à la soirée");
    verifier((await page.textContent("#donjon-fiche .df-soiree")).includes("Retirer"), "bouton devient « Retirer de ma soirée »");
    await page.evaluate(() => { window.__soiree.basculer(2, "B"); window.__soiree.basculer(3, "C"); window.__soiree.basculer(4, "D"); });
    await page.waitForTimeout(150);
    verifier((await page.textContent("#soiree-compte")) === "(3/3)", "3 donjons au plus");
    const ordreSoiree = await page.$$eval("#soiree-liste li b", (l) => l.map((x) => x.textContent));
    verifier(JSON.stringify(ordreSoiree) === JSON.stringify(["Donjon 3", "Donjon 2", "Donjon 1"]), "ordre calculé affiché → " + JSON.stringify(ordreSoiree));
    verifier((await page.textContent("#soiree-liste")).includes("zaap [5,-18]") && (await page.textContent("#soiree-liste")).includes("à pied"), "zaap proche et marche affichés");
    await page.click("#soiree-liste li:nth-child(2) b");
    await page.waitForTimeout(80);
    verifier(await page.evaluate(() => window.__copie) === "/travel 1,-1", "clic sur une étape : /travel de l'entrée copié → " + await page.evaluate(() => window.__copie));
    await page.click("#soiree-vider");
    await page.waitForTimeout(80);
    verifier(await page.$eval("#soiree", (d) => d.hidden), "soirée vidée");
    await page.evaluate(() => window.__declencher("donnees-secours", "2026-12-17 21:00"));
    await page.waitForTimeout(80);
    verifier(!(await page.$eval("#donjons-secours", (d) => d.hidden)) && (await page.textContent("#donjons-secours")).includes("2026-12-17 21:00"), "DofusDB en panne : bandeau avec la date des données gardées");
    // La Source (0.56.9) : filtre 🌊, fiche réduite sans réseau avec l'entrée intégrée.
    await page.fill("#donjons-cherche", "");
    await page.click("#donjons-source");
    await page.waitForTimeout(80);
    verifier(JSON.stringify(await page.$$eval("#donjons-liste li[data-id] .nom", (l) => l.map((x) => x.textContent))) === JSON.stringify(["🌊 Échos Hiératiques", "🌊 Arène Vitrifiée (Aventure) ✍"]), "🌊 La Source : seulement ses donjons");
    await page.click("#donjons-liste li[data-id='220']");
    await page.waitForFunction(() => document.getElementById("donjon-fiche").textContent.includes("Profondeurs Turquoise"), null, { timeout: 3000 }).catch(() => {});
    const ficheS = await page.textContent("#donjon-fiche");
    verifier(ficheS.includes("fiche réduite") && ficheS.includes("Profondeurs Turquoise") && ficheS.includes("Tiama") && ficheS.includes("Entrée [2,5]"), "sans réseau : fiche de La Source intégrée (monde, boss, entrée)");
    await page.click("#donjons-source");
    await page.locator("#section-donjons").screenshot({ path: CAPT + "/28-donjons.png" });
    await onglet(page, "reglages");
    // Paquet de données (0.56.10) : version, vérification, retour aux données de l'appli.
    verifier((await page.textContent("#donnees-version")) === "celles de l'appli" && await page.$eval("#donnees-revenir", (b) => b.hidden), "données : celles de l'appli au départ, pas de retour possible");
    await page.click("#donnees-verifier");
    await page.waitForFunction(() => document.getElementById("donnees-info").textContent.includes("prochain démarrage"), null, { timeout: 3000 }).catch(() => {});
    verifier((await page.textContent("#donnees-info")).includes("2026-12-18-abc") && !(await page.$eval("#donnees-integrees", (b) => b.hidden)), "↻ Vérifier : nouveau paquet prêt pour le prochain démarrage");
    await page.click("#donnees-integrees");
    await page.waitForFunction(() => !document.getElementById("donnees-revenir").hidden, null, { timeout: 3000 }).catch(() => {});
    verifier(!(await page.$eval("#donnees-revenir", (b) => b.hidden)), "données de l'appli reprises : retour au paquet possible");
    await onglet(page, "outils");
    // Carnet de farm (0.59).
    await page.fill("#farm-nom", "Frêne");
    await page.fill("#farm-prix", "20");
    await page.click("#farm-demarrer");
    await page.click("[data-farm='10']");
    await page.click("[data-farm='5']");
    await page.fill("#farm-saisie", "3");
    await page.press("#farm-saisie", "Enter");
    verifier((await page.textContent("#farm-compte")) === "18", "farm : compteur +10 +5 +3 = 18");
    // 18 en 30 min → 36 / h, 720 k / h.
    await page.evaluate(() => { const c = JSON.parse(localStorage.getItem("carnet-farm")); c.session.debut = Date.now() - 1800000; localStorage.setItem("carnet-farm", JSON.stringify(c)); window.__farm.afficher(); });
    verifier((await page.textContent("#farm-rythme")).includes("36 / h") && (await page.textContent("#farm-rythme")).includes("720 k / h"), "farm : rythme à l'heure et kamas à l'heure → " + await page.textContent("#farm-rythme"));
    await page.click("#farm-finir");
    verifier((await page.textContent("#farm-archives")).includes("Frêne : 18") && await page.isVisible("#farm-nom"), "farm : session gardée dans le carnet");
    // Calculateurs (0.59.5) : craft (recette × prix retenus) et dégâts après résistances.
    await page.fill("#calc-objet", "potion");
    await page.waitForSelector("#calc-resultats button", { timeout: 3000 }).catch(() => {});
    await page.click("#calc-resultats button");
    await page.waitForSelector("#calc-recette tr[data-id]", { timeout: 3000 }).catch(() => {});
    verifier((await page.$$("#calc-recette tr[data-id]")).length === 2, "calcul de craft : 2 ingrédients de la recette");
    await page.fill("#calc-nombre", "2");
    await page.fill("#calc-recette tr[data-id='289'] .calc-prix", "100");
    await page.fill("#calc-recette tr[data-id='311'] .calc-prix", "50");
    await page.fill("#calc-recette .calc-ligne .calc-prix", "800");
    const tot = await page.textContent("#calc-total");
    verifier(tot.includes("1\u202f100 k") || tot.includes("1 100 k") || tot.includes("1100 k"), "craft : 2 × (5 × 100 + 1 × 50) = 1 100 k → " + tot);
    verifier(tot.includes("bénéfice"), "craft : bénéfice avec le prix de vente");
    verifier(JSON.parse(await page.evaluate(() => localStorage.getItem("prix-hdv")))["289"] === 100, "craft : prix retenus pour la prochaine fois");
    await page.fill("#calc-degats", "1000"); await page.fill("#calc-res-pc", "70"); await page.fill("#calc-res-fixe", "100");
    verifier((await page.textContent("#calc-degats-resultat")).includes("Dégâts reçus : 450") && (await page.textContent("#calc-degats-resultat")).includes("plafonnée"), "dégâts : (1000 − 100) × 50 % = 450, plafond joueur");
    await onglet(page, "reglages");
    // Avis (0.59.7) : note + texte envoyés, champ vidé.
    await page.click("#avis-etoiles button[data-note='4']");
    await page.fill("#avis-texte", "Super appli");
    await page.click("#avis-envoyer");
    await page.waitForTimeout(100);
    verifier(JSON.stringify(await page.evaluate(() => window.__avis.filter((x) => x.genre === "general")[0])) === JSON.stringify({ genre: "general", note: 4, texte: "Super appli", donjon: null }) && (await page.textContent("#avis-etat")).includes("Merci"), "avis : note et texte envoyés, merci affiché");
    await onglet(page, "outils");
    // Second écran (0.59.5) : l'autre écran est proposé par défaut.
    verifier((await page.$eval("#ecran-cible", (s) => s.value)) === "1", "second écran : l'écran non principal est choisi par défaut");
    await page.click("#ecran-envoyer");
    await page.waitForTimeout(100);
    verifier((await page.evaluate(() => window.__envoiEcran && window.__envoiEcran.index)) === 1 && (await page.textContent("#message")).includes("4 fenêtre(s) envoyée(s) sur Écran 2"), "second écran : fenêtres envoyées sur l'écran 2");
    await page.evaluate(() => window.__declencher("donnees-maj", { version: "2026-12-19-def" }));
    await page.waitForTimeout(150);
    verifier((await page.textContent("#message")).includes("Nouvelles données Kompagnon (2026-12-19-def)"), "alerte « nouvelles données » quand un paquet arrive en fond");
    await onglet(page, "reglages");
    // Mode sûr : une fonction a planté → listée dans Dépannage, Réactiver la retire.
    await page.evaluate(() => {
      window.__modeSur = { incidents: [{ cle: "position", nom: "Position automatique", fois: 2, date: "2026-12-18 04:00", message: "boum", coupee: true }], rapport: "Kompagnon 0.55.0 — rapport" };
      window.__declencher("mode-sur", { cle: "position", nom: "Position automatique", message: "boum" });
    });
    await page.waitForTimeout(150);
    verifier(await page.$eval("#mode-sur", (d) => !d.hidden) && (await page.textContent("#mode-sur-liste")).includes("Position automatique"), "mode sûr : la fonction plantée est listée");
    verifier((await page.textContent("#message")).includes("a planté"), "mode sûr : message en bas de la fenêtre");
    await page.locator("#section-depannage").screenshot({ path: CAPT + "/27-mode-sur.png" });
    await page.click("#mode-sur-liste button");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "reactiver_fonction")).pop()) === JSON.stringify({ cle: "position" }) && await page.$eval("#mode-sur", (d) => d.hidden), "Réactiver → reactiver_fonction, liste vidée");
    await onglet(page, "equipe");
    await page.click("#enregistrer");
    await page.waitForTimeout(200);
    const enr = await appels(page, "enregistrer_config");
    verifier(enr.length === 1 && enr[0].config.persos.length === 3, "Enregistrer envoie la team complète");
    verifier(enr[0].config.mixeur_actif === true && enr[0].config.mixeur_niveau === 30 && enr[0].config.mixeur_fondu_ms === 250, "Enregistrer garde les réglages du mixeur");
    verifier(enr[0].config.mixeur_persos.Eni.niveau === 0 && !enr[0].config.mixeur_persos.Enu, "Enregistrer garde les profils de son");
    // Équipe par code (0.58).
    verifier(await page.isVisible("#equipe-code-saisi") && await page.isVisible("#equipe-pseudo-creer"), "équipe : créer ou rejoindre avec un code");
    await page.fill("#equipe-code-saisi", "k7m2o9qxp");
    verifier((await page.inputValue("#equipe-code-saisi")) === "K7M2-9QXP", "saisie du code : majuscules, tiret, O retiré");
    await page.fill("#equipe-pseudo-creer", "Kevin");
    await page.click("button:has-text('Créer et avoir un code')");
    await page.waitForTimeout(200);
    verifier(JSON.stringify((await appels(page, "equipe_creer")).pop()) === JSON.stringify({ nom: "Kevin", perso: "Cra", dureeH: 24, limite: 8 }), "créer : pseudo, perso, code valable 24 h, 8 membres");
    verifier((await page.textContent(".equipe-le-code")) === "K7M2-9QXP" && (await page.textContent(".equipe-demandes")).includes("Lou (Eni)"), "code affiché + demande de Lou à valider");
    await page.click(".equipe-demande button:has-text('Accepter')");
    await page.waitForTimeout(200);
    const membres = await page.$$eval(".equipe-membre", (l) => l.map((x) => x.textContent));
    verifier(membres.length === 2 && membres[1].includes("Lou") && membres[1].includes("L'éveil du Tofu · étape 2/3"), "vue Groupe : Lou accepté, son étape affichée → " + JSON.stringify(membres));
    const drapeaux = await page.evaluate(() => JSON.parse(localStorage.getItem("carte-objectifs-equipe") || "[]"));
    verifier(drapeaux.length === 1 && drapeaux[0].x === 3 && drapeaux[0].perso === "Lou", "drapeaux croisés : objectif de Lou envoyé à la mini-map");
    await page.click(".equipe-messages button:has-text('Je suis prêt.')");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "equipe_message")).pop()) === JSON.stringify({ genre: "msg", texte: "Je suis prêt." }), "message préfabriqué envoyé");
    await page.check("#equipe-pause");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "equipe_pause")).pop()) === JSON.stringify({ pause: true }), "Pause du partage");
    await page.locator("#section-equipe-code").screenshot({ path: CAPT + "/33-equipe.png" });
    await page.click(".equipe-expulser");
    await page.waitForTimeout(150);
    verifier((await page.$$(".equipe-membre")).length === 1, "admin : membre retiré");
    await page.click(".equipe-outils button:has-text('Quitter')");
    await page.waitForTimeout(150);
    verifier(await page.isVisible("#equipe-code-saisi"), "équipe quittée : retour à l'accueil");
    // Cadres de couleur (v0.42).
    verifier(enr[0].config.cadres_visibles === true && enr[0].config.nom_cadres === "haut", "Enregistrer garde les cadres de couleur (activés, nom en haut)");
    verifier(await page.isChecked("#cadres"), "case « Cadre de couleur » cochée par défaut");
    const pastilles = await page.$$eval("#team input.couleur-cadre", (l) => l.map((i) => i.value));
    verifier(pastilles.length >= 2 && pastilles[0] === "#3b9cff" && pastilles[1] === "#4cd964", "pastille de couleur par perso (bleu, vert)");
    await page.$eval("#team input.couleur-cadre", (i) => { i.value = "#ffd23f"; i.dispatchEvent(new Event("change")); });
    await page.waitForTimeout(100);
    const coul = await appels(page, "couleur_perso");
    verifier(coul.length === 1 && coul[0].nom === "Cra" && coul[0].couleur === "#ffd23f", "changer la pastille envoie la couleur du perso");
    await page.selectOption("#nom-cadres", "bas-droite");
    await page.waitForTimeout(100);
    let rc = await appels(page, "reglage_cadres");
    verifier(rc.length === 1 && rc[0].visibles === true && rc[0].position === "bas-droite", "place du nom appliquée tout de suite");
    await page.click("#cadres");
    await page.waitForTimeout(100);
    rc = await appels(page, "reglage_cadres");
    verifier(rc.length === 2 && rc[1].visibles === false && await page.isDisabled("#nom-cadres"), "décocher coupe les cadres (et grise la place du nom)");
    await page.click("#cadres");
    await page.waitForTimeout(100);
    await page.screenshot({ path: CAPT + "/1b-principale-cadres.png", fullPage: true });
    verifier(enr[0].config.vignettes_visible === true, "Enregistrer envoie la case « vignettes live »");
    // La barre coche la chasse : la case de la fenêtre principale suit.
    await page.evaluate(() => window.__declencher("config-maj", Object.assign({}, window.__dernier || {}, { persos: [{ nom: "Cra", actif: true }, { nom: "Eni", actif: true }, { nom: "Enu", actif: false }], chasse_visible: true, barre_visible: false, pl_visible: true, guide_visible: false, opacite_guide: 80 })));
    await page.waitForTimeout(100);
    verifier(await page.isChecked("#chasse-visible"), "case chasse cochée après config-maj");
    verifier(!(await page.isChecked("#barre")), "case barre décochée après config-maj (icône près de l'horloge)");
    // Guide et chasse propres à chaque perso (coché par défaut).
    verifier(await page.isChecked("#overlays-par-perso"), "« Guide et chasse propres à chaque perso » coché par défaut");
    const avantPerso = (await appels(page, "enregistrer_config")).length;
    await page.evaluate(() => document.getElementById("overlays-par-perso").click());
    await page.waitForTimeout(150);
    let enrPerso = await appels(page, "enregistrer_config");
    verifier(enrPerso.length === avantPerso + 1 && enrPerso[enrPerso.length - 1].config.overlays_par_perso === false, "décocher enregistre tout de suite (overlay commun à la team)");
    verifier((await page.textContent("#message")).includes("toute la team"), "message « les mêmes pour toute la team »");
    await page.evaluate(() => document.getElementById("overlays-par-perso").click());
    await page.waitForTimeout(150);
    enrPerso = await appels(page, "enregistrer_config");
    verifier(enrPerso[enrPerso.length - 1].config.overlays_par_perso === true, "recocher : chaque perso a son overlay");
    verifier((await page.textContent("#message")).includes("l'overlay est libre"), "message « sur un autre perso, l'overlay est libre »");
    await page.evaluate(() => window.__declencher("erreur", "Aucune fenêtre Dofus ouverte"));
    verifier((await page.textContent("#message")).includes("Aucune fenêtre Dofus ouverte"), "les erreurs de l'appli s'affichent");
    await page.evaluate(() => window.__declencher("maj-disponible", { version: "0.37" }));
    await page.waitForTimeout(100);
    verifier((await appels(page, "verifier_maj")).length >= 2, "maj-disponible relance la vérification");
    await page.screenshot({ path: CAPT + "/2-principale.png", fullPage: true });

    // Installation de la mise à jour : confirmation, puis progression.
    await page.click("#banniere-maj button:has-text('Installer maintenant')");
    verifier((await page.textContent("#banniere-maj")).includes("Installer la version 0.37 maintenant ?"), "confirmation avant d'installer");
    verifier((await appels(page, "installer_maj")).length === 0, "rien n'est installé avant la confirmation");
    await page.screenshot({ path: CAPT + "/2b-maj-confirmation.png" });
    await page.click("#banniere-maj button:has-text('Pas maintenant')");
    verifier(await page.isVisible("#banniere-maj button:has-text('Installer maintenant')"), "« Pas maintenant » revient au bandeau");
    // Échec du téléchargement : message clair, on peut réessayer.
    await page.evaluate(() => (window.__majEchec = true));
    await page.click("#banniere-maj button:has-text('Installer maintenant')");
    await page.click("#banniere-maj button:has-text('Oui, installer')");
    await page.waitForTimeout(150);
    verifier((await page.evaluate(() => window.__progressionVue || "")).includes("50 %"), "progression en % pendant le téléchargement → " + (await page.evaluate(() => window.__progressionVue)));
    verifier((await page.textContent("#message")).includes("téléchargement coupé"), "échec affiché");
    verifier(await page.isVisible("#banniere-maj button:has-text('Réessayer')") && await page.isVisible("#banniere-maj button:has-text('Télécharger à la main')"), "après un échec : Réessayer + Télécharger à la main");
    await page.screenshot({ path: CAPT + "/2c-maj-echec.png" });
    // Réussite.
    await page.evaluate(() => (window.__majEchec = false));
    await page.click("#banniere-maj button:has-text('Réessayer')");
    await page.click("#banniere-maj button:has-text('Oui, installer')");
    await page.waitForTimeout(150);
    verifier((await appels(page, "installer_maj")).length === 2, "installer_maj appelé après confirmation");
    verifier((await page.textContent("#banniere-maj")).includes("redémarre"), "« Kompagnon redémarre… » affiché");
    await page.screenshot({ path: CAPT + "/2d-maj-redemarre.png" });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Rubriques repliables (0.59.9) ----------
  console.log("Rubriques repliables");
  {
    // Contexte neuf : aucune rubrique retenue → réglage par défaut (seuls les minuteurs ouverts).
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 }, "if (!sessionStorage.getItem('deja')) { sessionStorage.setItem('deja', '1'); localStorage.setItem('rubriques-ouvertes', JSON.stringify(['section-minuteurs'])); }");
    await onglet(page, "reglages");
    verifier(!(await page.isVisible("#mixeur-actif")) && !(await page.isVisible("#taille-jeu")) && (await page.isVisible("#section-affichage .resume-repli")), "Réglages : rubriques repliées par défaut, une ligne de résumé chacune");
    const haut = await page.evaluate(() => document.querySelector('.panneau[data-panneau="reglages"]').scrollHeight);
    verifier(haut < 1100, "Réglages : la page tient sans long défilement (" + haut + " px)");
    await page.click("#section-affichage h2");
    verifier(await page.isVisible("#taille-jeu") && !(await page.isVisible("#section-affichage .resume-repli")), "clic sur le titre : la rubrique s'ouvre");
    verifier(JSON.parse(await page.evaluate(() => localStorage.getItem("rubriques-ouvertes"))).includes("section-affichage") && !(await page.isVisible("#mixeur-actif")), "rubrique ouverte retenue (les autres restent repliées)");
    await page.click("#section-affichage h2");
    await page.waitForSelector("#taille-jeu", { state: "hidden", timeout: 3000 }).catch(() => {});
    verifier(!(await page.isVisible("#taille-jeu")), "nouveau clic : la rubrique se replie");
    await onglet(page, "outils");
    verifier(await page.isVisible("#minu-nom") || await page.isVisible("#section-minuteurs input"), "Outils : minuteurs ouverts par défaut");
    await page.click("#avis-lien");
    await page.waitForTimeout(200);
    verifier(await page.isVisible("#avis-texte"), "lien « 💬 Avis » : ouvre Réglages et la rubrique Avis");
    await page.screenshot({ path: CAPT + "/40-reglages-replies.png" });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- FR/EN (0.59.8) ----------
  console.log("Langue");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 });
    verifier((await page.textContent('.onglet[data-onglet="carte"]')).includes("Carte"), "français par défaut");
    await onglet(page, "reglages");
    await Promise.all([page.waitForNavigation(), page.selectOption("#langue", "en")]);
    await page.waitForTimeout(300);
    verifier(await page.evaluate(() => localStorage.getItem("langue")) === "en", "choix « English » enregistré, la fenêtre se recharge");
    await contexte.close();
  }
  {
    // Fenêtre ouverte avec l'anglais déjà choisi.
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 }, "localStorage.setItem('langue', 'en');");
    verifier((await page.textContent('.onglet[data-onglet="carte"]')).includes("Map") && (await page.textContent('.onglet[data-onglet="equipe"]')).includes("Team"), "anglais : onglets traduits");
    verifier((await page.textContent("#section-affichage h2")).trim() === "Display" && (await page.$eval("#langue", (s) => s.value)) === "en", "anglais : titres traduits, choix affiché");
    verifier((await page.getAttribute("#donjons-cherche", "placeholder") || "").includes("Dungeon"), "anglais : textes d'aide des champs traduits");
    verifier((await page.getAttribute('.onglet[data-onglet="quetes"]', "title")).startsWith("Quest guide"), "anglais : infobulles traduites");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Annonce parlée du tour ----------
  console.log("Annonce du tour");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 });
    await onglet(page, "combat");
    await page.waitForTimeout(600);
    verifier(!(await page.isChecked("#annonce-tour")), "annonce du tour coupée par défaut");
    verifier((await page.evaluate(() => window.__naturelles.length)) === 0, "rien n'est préchargé tant que c'est coupé");
    // Un tour arrive alors que c'est coupé : le Rust n'émet rien, mais l'interface sait jouer.
    await page.check("#annonce-tour");
    await page.waitForTimeout(200);
    const reg = await appels(page, "reglage_annonce_tour");
    verifier(reg.length === 1 && reg[0].active === true, "cocher → reglage_annonce_tour(true) tout de suite");
    const demandes = await page.evaluate(() => window.__naturelles.map((n) => n.texte + "|" + n.voix));
    verifier(demandes.includes("Tour de Cra|fr-CH-ArianeNeural") && demandes.includes("Tour de Eni|fr-CH-ArianeNeural"), "phrases préchargées avec Ariane → " + JSON.stringify(demandes));
    verifier(!demandes.some((d) => d.startsWith("Tour de Enu")), "pas de préchargement pour le perso de côté");
    verifier((await page.evaluate(() => window.__sons.filter((s) => s !== "pause").length)) >= 1, "cocher fait entendre un essai");
    // Début du tour de l'Eni (événement envoyé par le Rust).
    await page.evaluate(() => { window.__naturelles.length = 0; window.__sons.length = 0; window.__declencher("annonce-tour", "Tour de Eni"); });
    await page.waitForTimeout(100);
    verifier((await page.evaluate(() => window.__naturelles.map((n) => n.texte))).join() === "Tour de Eni", "annonce-tour demande « Tour de Eni »");
    verifier((await page.evaluate(() => window.__sons.filter((s) => s.startsWith("data:audio/mpeg")).length)) === 1, "le MP3 de la voix naturelle est joué");
    // Voix naturelle en panne : voix Windows française.
    await page.evaluate(() => { window.__naturellePanne = true; window.__paroles.length = 0; window.__declencher("annonce-tour", "Tour de Cra"); });
    await page.waitForTimeout(100);
    const p1 = await page.evaluate(() => window.__paroles.filter((p) => p.texte));
    verifier(p1.length === 1 && p1[0].texte === "Tour de Cra" && /French/.test(p1[0].voix || ""), "sans Internet : voix Windows française → " + JSON.stringify(p1));
    // Voix Windows choisie dans le guide : utilisée directement.
    await page.evaluate(() => { window.__naturellePanne = false; window.__naturelles.length = 0; window.__paroles.length = 0; });
    await page.evaluate(() => window.__declencher("config-maj", Object.assign(JSON.parse(JSON.stringify(window.__dernierConfig || {})), { persos: [{ nom: "Cra", actif: true }, { nom: "Eni", actif: true }], voix_nom: "Microsoft Hortense - French (France)", annonce_tour: true })));
    await page.evaluate(() => window.__declencher("annonce-tour", "Tour de Eni"));
    await page.waitForTimeout(100);
    const p2 = await page.evaluate(() => window.__paroles.filter((p) => p.texte));
    verifier(p2.length === 1 && p2[0].voix === "Microsoft Hortense - French (France)" && (await page.evaluate(() => window.__naturelles.length)) === 0, "voix Windows choisie : Hortense, sans appel au service");
    verifier(await page.isChecked("#annonce-tour"), "la case suit config-maj");
    await page.click("#enregistrer");
    await page.waitForTimeout(150);
    await page.screenshot({ path: CAPT + "/2f-annonce-tour.png", fullPage: true });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Mise à jour : version non installable, et premier lancement après une mise à jour ----------
  console.log("Mise à jour (cas particuliers)");
  {
    const contexte = await navigateur.newContext({ viewport: { width: 800, height: 740 }, locale: "fr-FR" });
    const page = await contexte.newPage();
    const erreurs = [];
    page.on("pageerror", (e) => erreurs.push("pageerror: " + e.message));
    await page.addInitScript({ content: "window.__majManuelle = true; window.__apresMaj = true;" });
    await page.addInitScript({ content: "if (!localStorage.getItem('rubriques-ouvertes')) localStorage.setItem('rubriques-ouvertes', '\"*\"');" });
    await page.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus, evenements })});` });
    await page.goto("file://" + path.join(UI, "index.html"));
    await page.waitForTimeout(1000);
    verifier(!(await page.isVisible("#banniere-maj button:has-text('Installer maintenant')")) && await page.isVisible("#banniere-maj button:has-text('Télécharger')"), "sans zip joint : seulement « Télécharger »");
    verifier((await page.textContent("#message")).includes("version 0.61.0 installée"), "après une mise à jour : « version 0.59.3 installée ✓ »");
    verifier(!(await page.isVisible("#panneau-neuf")) && await page.isVisible("#quoi-de-neuf .neuf-point"), "après une mise à jour : pas de gros panneau, juste le point doré sur « Quoi de neuf »");
    await page.screenshot({ path: CAPT + "/2e-apres-maj.png" });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Mise à jour automatique au lancement ----------
  console.log("Mise à jour automatique au lancement");
  {
    const ouvrirAuto = async (init) => {
      const contexte = await navigateur.newContext({ viewport: { width: 800, height: 740 }, locale: "fr-FR" });
      const page = await contexte.newPage();
      const erreurs = [];
      page.on("pageerror", (e) => erreurs.push("pageerror: " + e.message));
      await page.addInitScript({ content: "window.__majAuto = true;" + (init || "") });
      await page.addInitScript({ content: "if (!localStorage.getItem('rubriques-ouvertes')) localStorage.setItem('rubriques-ouvertes', '\"*\"');" });
      await page.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus, evenements })});` });
      await page.goto("file://" + path.join(UI, "index.html"));
      await page.waitForTimeout(700);
      return { page, erreurs, contexte };
    };
    // 1) Activée : compte à rebours, puis installation sans aucun clic.
    let { page, erreurs, contexte } = await ouvrirAuto();
    verifier((await page.textContent("#banniere-maj")).includes("installation automatique dans"), "au lancement : « installation automatique dans 5 s »");
    verifier((await appels(page, "installer_maj")).length === 0, "rien n'est installé pendant le compte à rebours");
    await page.screenshot({ path: CAPT + "/2f-maj-auto.png" });
    await page.waitForTimeout(5300);
    verifier((await appels(page, "installer_maj")).length === 1, "après 5 s : installer_maj appelé tout seul, sans clic");
    verifier((await page.textContent("#banniere-maj")).includes("redémarre"), "MAJ auto : « Kompagnon redémarre… »");
    await onglet(page, "reglages");
    verifier(await page.isChecked("#maj-auto"), "case « Installer les mises à jour tout seul » cochée");
    verifier((await page.inputValue("#r-objectif")).includes("O"), "Réglages : touche « objectif fait » (Ctrl+Maj+O) → " + (await page.inputValue("#r-objectif")));
    await page.click("#maj-auto");
    await page.waitForTimeout(100);
    const rm = await appels(page, "reglage_maj_auto");
    verifier(rm.length === 1 && rm[0].active === false, "décocher → reglage_maj_auto(false) tout de suite");
    await page.screenshot({ path: CAPT + "/2g-maj-auto-reglage.png" });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
    // 2) « Annuler » : retour au bandeau classique, rien n'est installé.
    ({ page, erreurs, contexte } = await ouvrirAuto());
    await page.click("#banniere-maj button:has-text('Annuler')");
    await page.waitForTimeout(5500);
    verifier((await appels(page, "installer_maj")).length === 0, "Annuler : rien n'est installé");
    verifier(await page.isVisible("#banniere-maj button:has-text('Installer maintenant')"), "Annuler : bandeau « Installer maintenant » à la place");
    await page.click("#banniere-maj button:has-text('Installer maintenant')");
    verifier((await page.textContent("#banniere-maj")).includes("maintenant ?"), "après Annuler, le bouton redemande confirmation (pas de 2e auto)");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
    // 3) « Installer tout de suite ».
    ({ page, erreurs, contexte } = await ouvrirAuto());
    await page.click("#banniere-maj button:has-text('Installer tout de suite')");
    await page.waitForTimeout(150);
    verifier((await appels(page, "installer_maj")).length === 1, "« Installer tout de suite » n'attend pas les 5 s");
    await page.waitForTimeout(5200);
    verifier((await appels(page, "installer_maj")).length === 1, "le compte à rebours ne relance pas une 2e installation");
    await contexte.close();
    // 4) Juste après une MAJ : jamais de MAJ auto (pas de boucle), bandeau classique.
    ({ page, erreurs, contexte } = await ouvrirAuto("window.__apresMaj = true;"));
    verifier(!(await page.textContent("#banniere-maj")).includes("automatique"), "juste après une MAJ : pas de MAJ auto (anti-boucle)");
    await page.waitForTimeout(5300);
    verifier((await appels(page, "installer_maj")).length === 0, "juste après une MAJ : rien d'installé");
    await contexte.close();
    // 5) Version sans zip installable : bandeau classique même si la case est cochée.
    ({ page, erreurs, contexte } = await ouvrirAuto("window.__majManuelle = true;"));
    verifier(!(await page.textContent("#banniere-maj")).includes("automatique"), "sans zip joint : pas de MAJ auto");
    await contexte.close();
    // 6) Version d'on vient de revenir : pas réinstallée toute seule.
    ({ page, erreurs, contexte } = await ouvrirAuto("window.__majAutoSauf = '0.37';"));
    verifier(!(await page.textContent("#banniere-maj")).includes("automatique") && await page.isVisible("#banniere-maj button:has-text('Installer maintenant')"), "version refusée après un retour : bandeau classique, pas de MAJ auto");
    await contexte.close();
    // 7) Filet de sécurité : revenir à la version d'avant (double clic de confirmation), sauvegardes.
    ({ page, erreurs, contexte } = await ouvrirAuto("window.__majManuelle = true; window.__versionPrecedente = '0.53.0';"));
    await onglet(page, "reglages");
    verifier(await page.isVisible("#maj-precedente") && (await page.textContent("#maj-precedente")).includes("0.53.0"), "Réglages : « Version d'avant gardée : 0.53.0 »");
    await page.click("#maj-revenir");
    verifier((await appels(page, "revenir_version_precedente")).length === 0 && (await page.textContent("#maj-revenir")).includes("Sûr"), "1er clic : demande confirmation, rien n'est fait");
    await page.screenshot({ path: CAPT + "/2h-maj-version-avant.png" });
    await page.click("#maj-revenir");
    await page.waitForTimeout(150);
    verifier((await appels(page, "revenir_version_precedente")).length === 1 && (await page.textContent("#message")).includes("redémarre"), "2e clic : retour à la 0.53.0, Kompagnon redémarre");
    await page.click("#maj-sauvegardes");
    verifier((await appels(page, "ouvrir_sauvegardes")).length === 1, "bouton « Sauvegardes de mes réglages »");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
    ({ page, erreurs, contexte } = await ouvrirAuto("window.__majManuelle = true;"));
    await onglet(page, "reglages");
    verifier(!(await page.isVisible("#maj-precedente")), "pas de version d'avant : la ligne est cachée");
    await contexte.close();
  }

  // ---------- Mise à jour vue en fond : pas de re-notification ----------
  console.log("Mise à jour trouvée en fond (toutes les 6 h)");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 });
    await page.waitForTimeout(600);
    // Confirmation en cours : une nouvelle vérification en fond ne l'efface pas.
    await page.click("#banniere-maj button:has-text('Installer maintenant')");
    await page.evaluate(() => window.__declencher("maj-disponible", { version: "0.37" }));
    await page.waitForTimeout(150);
    verifier((await page.textContent("#banniere-maj")).includes("Installer la version 0.37 maintenant ?"), "la vérification en fond n'efface pas la confirmation en cours");
    await page.click("#banniere-maj button:has-text('Pas maintenant')");
    // « Plus tard » : le bandeau part, un petit lien reste en haut.
    await page.click("#banniere-maj button:has-text('Plus tard')");
    verifier(!(await page.isVisible("#banniere-maj")), "« Plus tard » ferme le bandeau");
    verifier(await page.isVisible("#maj-rappel") && (await page.textContent("#maj-rappel")).includes("0.37"), "petit lien « ⬆ 0.37 disponible » en haut");
    await page.screenshot({ path: CAPT + "/2f-maj-plus-tard.png" });
    await page.evaluate(() => window.__declencher("maj-disponible", { version: "0.37" }));
    await page.waitForTimeout(150);
    verifier(!(await page.isVisible("#banniere-maj")), "même version retrouvée 6 h plus tard : pas de nouveau bandeau");
    // Redémarrage de l'appli : toujours pas de bandeau pour la 0.37.
    await page.reload();
    await page.waitForTimeout(900);
    verifier(!(await page.isVisible("#banniere-maj")) && await page.isVisible("#maj-rappel"), "après redémarrage : pas de bandeau pour la 0.37, juste le lien");
    // Le lien rouvre le bandeau.
    await page.click("#maj-rappel");
    verifier(await page.isVisible("#banniere-maj button:has-text('Installer maintenant')"), "le lien réaffiche le bandeau");
    verifier(!(await page.isVisible("#maj-rappel")), "le lien disparaît quand le bandeau est là");
    await page.click("#banniere-maj button:has-text('Plus tard')");
    // Une version encore plus récente sort : le bandeau revient.
    await page.evaluate(() => { window.__majVersion = "0.38"; window.__declencher("maj-disponible", { version: "0.38" }); });
    await page.waitForTimeout(150);
    verifier(await page.isVisible("#banniere-maj") && (await page.textContent("#banniere-maj")).includes("0.38"), "nouvelle version 0.38 : le bandeau revient");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Barre ----------
  console.log("Barre de la team");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "barre.html", { width: 640, height: 80 });
    await page.waitForTimeout(400);
    const noms = await page.$$eval("#persos .perso .nom", (l) => l.map((n) => n.textContent));
    verifier(JSON.stringify(noms) === JSON.stringify(["Cra", "Eni"]), "barre : Cra et Eni (Enu est de côté) → " + JSON.stringify(noms));
    verifier((await page.getAttribute("#persos .perso:first-child", "class")).includes("actif"), "Cra en surbrillance (perso devant)");
    await page.click("#persos .perso:nth-child(2)");
    await page.waitForTimeout(100);
    verifier(JSON.stringify(await appels(page, "aller_a")) === JSON.stringify([{ nom: "Eni" }]), "clic sur Eni → aller_a(Eni)");
    verifier((await page.getAttribute("#persos .perso:nth-child(2)", "class")).includes("actif"), "Eni passe en surbrillance");
    verifier((await appels(page, "ajuster_barre")).length >= 1, "la barre demande sa taille");
    verifier(await page.$eval("#persos .perso:nth-child(1) .pastille", (e) => e.classList.contains("coloree") && e.style.getPropertyValue("--couleur-compte") === "#3b9cff"), "pastille de Cra à la couleur de son compte");
    await page.screenshot({ path: CAPT + "/3-barre.png" });
    // Boutons dans l'ordre par défaut, puis ⚔ Donjon (grisé hors donjon), ◧ état et ⇅ sens.
    const ids = await page.$$eval("#outils .outil", (l) => l.map((b) => b.id));
    verifier(JSON.stringify(ids) === JSON.stringify(["b-carte", "b-quetes", "b-chasse", "b-pl", "b-son", "b-kompagnon", "b-donjon", "b-etat", "b-sens"]), "barre : boutons dans l'ordre → " + JSON.stringify(ids));
    verifier(await page.$eval("#b-donjon", (b) => b.disabled), "⚔ Donjon grisé hors donjon");
    // Pastilles de statut : position fiable = vert, incertaine = orange.
    await page.evaluate(() => window.__declencher("position-joueur", { x: 4, y: -18, fiable: true }));
    await page.waitForTimeout(80);
    verifier(await page.$eval("#b-carte .point", (p) => p.className) === "point ok", "position fiable → pastille verte sur la carte");
    await page.evaluate(() => window.__declencher("position-joueur", { x: 4, y: -18, fiable: false }));
    await page.waitForTimeout(80);
    verifier(await page.$eval("#b-carte .point", (p) => p.className) === "point doute", "position incertaine → pastille orange");
    // Donjon repéré : le bouton s'allume et clignote ; un clic ouvre l'onglet Donjons.
    await page.evaluate(() => window.__declencher("donjon-detecte", { nom: "Donjon des Bworks", suggere: true }));
    await page.waitForTimeout(80);
    verifier(await page.$eval("#b-donjon", (b) => !b.disabled && b.classList.contains("suggere")), "donjon repéré → ⚔ actif et clignotant");
    await page.screenshot({ path: CAPT + "/26-barre-donjon.png" });
    await page.click("#b-donjon");
    await page.waitForTimeout(80);
    verifier(await page.evaluate(() => window.__ouvertKompagnon) === "donjons", "clic ⚔ → Kompagnon s'ouvre sur l'onglet Donjons");
    verifier(!(await page.$eval("#b-donjon", (b) => b.classList.contains("suggere"))), "le clignotement s'arrête après le clic");
    await page.evaluate(() => window.__declencher("donjon-detecte", { id: 5, nom: "Cour du Bouftou Royal", suggere: true }));
    await page.waitForTimeout(80);
    await page.click("#b-donjon");
    await page.waitForTimeout(80);
    verifier(JSON.stringify(await appels(page, "donjon_ouvrir_fiche")) === JSON.stringify([{ id: 5 }]), "donjon reconnu : ⚔ ouvre directement sa fiche");
    await page.evaluate(() => window.__declencher("donjon-detecte", null));
    await page.waitForTimeout(80);
    verifier(await page.$eval("#b-donjon", (b) => b.disabled), "sortie du donjon : ⚔ grisé");
    // Trois états : normale → étendue (libellés) → réduite (icônes) → normale.
    await page.click("#b-etat");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "reglage_barre_etat"))[0]) === JSON.stringify({ etat: "etendue" }), "◧ → barre étendue");
    verifier(await page.$eval("#b-carte .lib", (l) => getComputedStyle(l).display !== "none"), "étendue : les libellés s'affichent");
    await page.screenshot({ path: CAPT + "/26-barre-etendue.png" });
    await page.click("#b-etat");
    await page.waitForTimeout(100);
    verifier((await appels(page, "reglage_barre_etat"))[1].etat === "reduite", "◧ → barre réduite");
    verifier(await page.$eval("#b-carte", (b) => getComputedStyle(b).display === "none") && await page.$eval("#b-donjon", (b) => getComputedStyle(b).display !== "none"), "réduite : outils cachés sauf ⚔ et ◧");
    await page.screenshot({ path: CAPT + "/3-barre-compacte.png" });
    await page.click("#b-etat");
    await page.waitForTimeout(100);
    await page.click("#b-quetes");
    verifier(JSON.stringify((await appels(page, "afficher_guide"))[0]) === JSON.stringify({ visible: false }), "bouton G → cache le guide (il était visible)");
    // Son : pause du mixeur, pastille rouge.
    await page.click("#b-son");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "pause_mixeur"))[0]) === JSON.stringify({ pause: true }), "bouton 🔉 → pause du mixeur");
    verifier(await page.$eval("#b-son", (b) => b.textContent.includes("🔇")), "le bouton passe en 🔇");
    // Ordre choisi dans Kompagnon : la barre suit.
    await page.evaluate(() => window.__declencher("config-maj", Object.assign({}, window.__config || {}, { persos: [{ nom: "Cra", actif: true }, { nom: "Eni", actif: true }], barre_boutons: ["son", "carte"] })));
    await page.waitForTimeout(100);
    const ids2 = await page.$$eval("#outils .outil", (l) => l.map((b) => b.id));
    verifier(JSON.stringify(ids2) === JSON.stringify(["b-son", "b-carte", "b-donjon", "b-etat", "b-sens"]), "ordre perso (son, carte) appliqué → " + JSON.stringify(ids2));
    // Taille des fenêtres en jeu : la barre rétrécit et redemande sa taille.
    const avant = (await appels(page, "ajuster_barre")).slice(-1)[0];
    await page.evaluate(() => window.__declencher("taille-jeu", 0.8));
    await page.waitForTimeout(150);
    const apres = (await appels(page, "ajuster_barre")).slice(-1)[0];
    verifier(apres && avant && apres.largeur < avant.largeur, "taille 80 % → la barre rétrécit (" + (avant && avant.largeur) + " → " + (apres && apres.largeur) + " px)");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Vignettes live ----------
  console.log("Vignettes live");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "vignettes.html", { width: 600, height: 240 });
    await page.waitForTimeout(400);
    const noms = await page.$$eval(".vignette .nom", (l) => l.map((n) => n.textContent));
    verifier(JSON.stringify(noms) === JSON.stringify(["Cra", "Eni"]), "vignettes : Cra et Eni (Enu est de côté) → " + JSON.stringify(noms));
    verifier((await page.getAttribute(".vignette:first-child", "class")).includes("actif"), "Cra en surbrillance (perso devant)");
    let places = await appels(page, "placer_vignettes");
    let dernier = places.slice(-1)[0];
    verifier(dernier && JSON.stringify(dernier.cases.map((c) => c.hwnd)) === "[1001,1002]", "une vignette par fenêtre Dofus (hwnd 1001, 1002)");
    const c0 = dernier.cases[0], c1 = dernier.cases[1];
    verifier(c0.largeur === 216 && c1.x > c0.x + c0.largeur && c1.y === c0.y, "cases en ligne, 216 px utiles (220 - liseré) : " + JSON.stringify(dernier.cases));
    // Proportions apprises : la 1re fenêtre est en 16/9 → écran 220 × 124, soit 216 × 120 dans le liseré.
    verifier(c0.hauteur === Math.round(220 * 900 / 1600) - 4, "hauteur adaptée aux proportions de la fenêtre Dofus (" + c0.hauteur + " px)");
    const ecran = await page.$eval(".vignette .ecran", (e) => e.getBoundingClientRect());
    verifier(Math.round(ecran.left) + 2 === c0.x && Math.round(ecran.top) + 2 === c0.y, "la case envoyée correspond à l'écran dessiné (dans le liseré)");
    verifier((await appels(page, "ajuster_vignettes")).length >= 1, "le panneau demande sa taille");
    await page.screenshot({ path: CAPT + "/18-vignettes.png" });
    await page.click(".vignette:nth-child(2)");
    await page.waitForTimeout(100);
    verifier(JSON.stringify(await appels(page, "aller_a")) === JSON.stringify([{ nom: "Eni" }]), "clic sur la vignette d'Eni → aller_a(Eni)");
    verifier((await page.getAttribute(".vignette:nth-child(2)", "class")).includes("actif"), "Eni passe en surbrillance");
    // Taille + : vignettes plus grandes, réglage retenu.
    await page.click("#b-plus");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "reglage_vignettes")).slice(-1)[0]) === JSON.stringify({ verticale: false, taille: 260, cacherActif: false }), "bouton + → 260 px, retenu");
    dernier = (await appels(page, "placer_vignettes")).slice(-1)[0];
    verifier(dernier.cases[0].largeur === 256, "les cases suivent la nouvelle taille (" + dernier.cases[0].largeur + " px)");
    // En colonne.
    await page.click("#b-sens");
    await page.waitForTimeout(150);
    dernier = (await appels(page, "placer_vignettes")).slice(-1)[0];
    verifier(dernier.cases[1].x === dernier.cases[0].x && dernier.cases[1].y > dernier.cases[0].y + dernier.cases[0].hauteur, "bouton ⇅ → vignettes en colonne");
    await page.screenshot({ path: CAPT + "/18-vignettes-colonne.png" });
    // Cacher le perso actif (Eni) : seule la vignette de Cra reste.
    await page.click("#b-actif");
    await page.waitForTimeout(150);
    verifier(JSON.stringify(await page.$$eval(".vignette .nom", (l) => l.map((n) => n.textContent))) === '["Cra"]', "bouton ◐ → la vignette du perso joué (Eni) disparaît");
    dernier = (await appels(page, "placer_vignettes")).slice(-1)[0];
    verifier(JSON.stringify(dernier.cases.map((c) => c.hwnd)) === "[1001]", "Windows ne projette plus que Cra");
    await page.evaluate(() => window.__declencher("perso-actif", "Cra"));
    await page.waitForTimeout(100);
    verifier(JSON.stringify(await page.$$eval(".vignette .nom", (l) => l.map((n) => n.textContent))) === '["Eni"]', "on passe sur Cra → c'est Eni qui s'affiche");
    // ✕ : panneau caché, plus aucune demande de placement.
    await page.click("#b-fermer");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "afficher_vignettes"))[0]) === JSON.stringify({ visible: false }), "bouton ✕ → cache le panneau");
    const nb = (await appels(page, "placer_vignettes")).length;
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    await page.waitForTimeout(100);
    verifier((await appels(page, "placer_vignettes")).length === nb, "panneau caché : plus rien n'est envoyé à Windows");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Vignettes façon EVE-O : estompées, zoom au survol, tour qui pulse ----------
  console.log("Vignettes façon EVE-O");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "vignettes.html", { width: 800, height: 400 });
    await page.waitForTimeout(400);
    const derniere = async () => (await appels(page, "placer_vignettes")).slice(-1)[0].cases;
    let cs = await derniere();
    verifier(cs[0].opacite === 255 && cs[1].opacite === 150, "perso joué (Cra) net, les autres estompés → " + JSON.stringify(cs.map((c) => c.opacite)));
    await page.evaluate(() => window.__declencher("perso-clignote", "Eni"));
    await page.waitForTimeout(150);
    verifier((await page.getAttribute(".vignette:nth-child(2)", "class")).includes("tour"), "tour d'Eni (sa fenêtre clignote) → sa vignette pulse");
    cs = await derniere();
    verifier(cs[1].opacite === 255, "pendant son tour, Eni n'est plus estompé");
    await page.screenshot({ path: CAPT + "/18-vignettes-tour.png" });
    await page.hover(".vignette:nth-child(2) .ecran");
    await page.waitForTimeout(600);
    cs = await derniere();
    verifier((await page.getAttribute(".vignette:nth-child(2)", "class")).includes("zoom") && cs[1].largeur > cs[0].largeur * 1.4, "souris sur Eni → sa vignette grandit (" + cs[0].largeur + " → " + cs[1].largeur + " px)");
    await page.screenshot({ path: CAPT + "/18-vignettes-zoom.png" });
    await page.mouse.move(790, 390);
    await page.waitForTimeout(200);
    verifier(!(await page.getAttribute(".vignette:nth-child(2)", "class")).includes("zoom"), "la souris part → taille normale");
    await page.click("#b-estomper");
    await page.waitForTimeout(150);
    cs = await derniere();
    verifier(cs.every((c) => c.opacite === 255) && (await page.evaluate(() => localStorage.getItem("vignettes-estomper"))) === "0", "bouton ◑ → plus rien d'estompé (retenu)");
    await page.click("#b-zoom");
    await page.hover(".vignette:nth-child(2) .ecran");
    await page.waitForTimeout(600);
    verifier(!(await page.getAttribute(".vignette:nth-child(2)", "class")).includes("zoom"), "bouton 🔍 coupé → pas de zoom au survol");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Guide ----------
  console.log("Guide de quêtes");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "guide.html", { width: 400, height: 640 });
    await page.waitForTimeout(400);
    verifier((await page.textContent("#perso")) === "Cra", "le guide suit le perso devant (Cra)");
    await page.evaluate(() => { localStorage.setItem("taille-jeu", "0.8"); window.__declencher("taille-jeu", 0.8); });
    await page.waitForTimeout(100);
    const r = await page.evaluate(() => { const b = document.getElementById("cadre").getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height), document.getElementById("cadre").style.zoom]; });
    verifier(r[2] === "0.8" && r[0] >= 398 && r[1] >= 638, "taille 80 % : le guide reste plein cadre " + JSON.stringify(r));
    await page.screenshot({ path: CAPT + "/4b-guide-taille-80.png" });
    await page.evaluate(() => { localStorage.removeItem("taille-jeu"); window.__declencher("taille-jeu", 1); });
    verifier(await page.isVisible("#alma-guide"), "almanax dans le guide");
    await page.fill("input[type=search]", "tofu");
    await page.waitForTimeout(700);
    const res = await page.textContent("#contenu");
    verifier(res.includes("L'éveil du Tofu") && res.includes("Le Tofu perdu"), "recherche « tofu » : résultats");
    await page.screenshot({ path: CAPT + "/4-guide-recherche.png" });
    await page.click("text=L'éveil du Tofu");
    await page.waitForTimeout(500);
    const vue = await page.textContent("#contenu");
    verifier(vue.includes("Aller voir Bob le PNJ"), "quête ouverte : objectifs affichés");
    await page.screenshot({ path: CAPT + "/5-guide-quete.png", fullPage: true });
    // Narration : désactivée par défaut, rien n'est lu.
    verifier((await page.textContent("#voix")) === "🔇", "voix désactivée par défaut (🔇)");
    verifier(!(await page.isVisible("#barre-voix")), "barre de voix cachée quand la voix est coupée");
    verifier((await page.evaluate(() => window.__paroles.filter((p) => p.texte).length + window.__naturelles.length)) === 0, "rien n'est lu tant que la voix est coupée");
    await page.click("#voix");
    await page.waitForTimeout(300);
    verifier((await page.textContent("#voix")) === "🔊", "clic → voix activée (🔊)");
    const rv = await appels(page, "reglage_voix");
    verifier(rv.length === 1 && rv[0].active === true, "réglage voix envoyé (sauvé dans config.json)");
    let dits = await page.evaluate(() => window.__naturelles);
    const premier = { texte: dits.map((d) => d.texte).join(" "), voix: (dits[0] || {}).voix };
    verifier(dits.length >= 3 && dits[0].texte === "L'éveil du Tofu.", "découpé en phrases, la 1re (nom de la quête) part seule → " + dits.length + " morceaux");
    verifier((premier.texte || "").includes("L'éveil du Tofu") && premier.texte.includes("Étape 1 sur 2"), "lit la quête et l'étape → " + premier.texte);
    verifier((premier.texte || "").includes("en 3, moins 5"), "lit la position « en 3, moins 5 »");
    verifier(premier.voix === "fr-CH-ArianeNeural", "voix naturelle Ariane demandée au Rust → " + premier.voix);
    verifier((await page.evaluate(() => window.__sons.filter((s) => s.startsWith("data:audio/mpeg;base64,")).length)) === dits.length, "chaque morceau de MP3 est joué, dans l'ordre");
    verifier((await page.evaluate(() => window.__paroles.filter((p) => p.texte).length)) === 0, "voix Windows (robotique) pas utilisée");
    const liste = await page.textContent("#choix-voix");
    verifier(liste.includes("Ariane") && liste.includes("Denise") && liste.includes("Hortense"), "liste : voix naturelles + voix Windows");
    verifier(!liste.includes("Zira"), "voix non françaises écartées");
    verifier(!(await page.evaluate(() => [...document.querySelectorAll("#choix-voix option")].some((o) => /Online/.test(o.value)))), "voix « Online » de WebView2 (qui ne marchent pas) écartées");
    verifier(!(await page.$eval("#choix-voix", (e) => e.classList.contains("alerte"))), "pas d'alerte orange quand la voix naturelle marche");
    await page.screenshot({ path: CAPT + "/5b-guide-voix.png" });
    const avantSuivante = dits.length;
    await page.click("#pied button:has-text('Suivante')");
    await page.waitForTimeout(300);
    dits = await page.evaluate(() => window.__naturelles);
    verifier((dits[avantSuivante] || {}).texte.startsWith("Étape 2 sur 2"), "Suivante → lit l'étape 2 → " + (dits[avantSuivante] || {}).texte);
    const avantCoche = dits.length;
    await page.evaluate(() => window.__declencher("perso-actif", "Cra"));
    await page.waitForTimeout(200);
    verifier((await page.evaluate(() => window.__naturelles.length)) === avantCoche, "pas relu sur un simple réaffichage");
    // Barre de persos + mode Suggestion (0.57).
    verifier(await page.isVisible("#barre-persos") && (await page.$$("#barre-persos .puce-perso")).length >= 2 && (await page.textContent("#barre-persos .puce-perso.actif")) .includes("Cra"), "guide : barre de persos, Cra actif");
    await page.evaluate(async () => { window.__fenetres = [{ hwnd: 1001, titre: "Cra - Crâ - 3.4.1 - Release", jeu: "Dofus" }, { hwnd: 1002, titre: "Eni - Eniripsa - 3.4.1 - Release", jeu: "Dofus" }]; await window.__lireFenetres(); });
    const pucesOuvertes = await page.$$eval("#barre-persos .puce-perso", (l) => l.map((e) => e.textContent.replace("•", "").trim()));
    verifier(pucesOuvertes.join() === "Cra,Eni", "guide : seuls les persos dont la fenêtre Dofus est ouverte → " + pucesOuvertes.join());
    await page.evaluate(async () => { window.__fenetres = null; await window.__lireFenetres(); });
    await page.evaluate(() => window.__TAURI__.core.invoke("lire_config").then((c) => window.__declencher("config-maj", Object.assign(c, { suivi_perso: "suggestion" }))));
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__declencher("perso-actif", "Eni"));
    await page.waitForTimeout(150);
    verifier((await page.textContent("#perso")) === "Cra" && (await page.$$("#barre-persos .puce-perso.propose")).length === 1, "mode Suggestion : Eni devant → proposé, le guide reste sur Cra");
    await page.click("#barre-persos .puce-perso.propose");
    await page.waitForTimeout(150);
    verifier((await page.textContent("#perso")) === "Eni", "clic sur la puce : le guide passe sur Eni");
    await page.evaluate(() => { window.__persoDevant = "Cra"; });
    await page.click("#barre-persos .puce-perso:has-text('Cra')");
    await page.evaluate(() => window.__TAURI__.core.invoke("lire_config").then((c) => window.__declencher("config-maj", Object.assign(c, { suivi_perso: "auto" }))));
    await page.waitForTimeout(150);
    // Pas d'Internet : repli sur la voix Windows, alerte orange, puis retour à la normale.
    await page.evaluate(() => { window.__naturellePanne = true; });
    await page.click("#relire");
    await page.waitForTimeout(300);
    const repli = await page.evaluate(() => window.__paroles.filter((p) => p.texte));
    verifier(repli.length === 1 && repli[0].voix === "Microsoft Hortense - French (France)", "sans Internet → voix Windows Hortense → " + JSON.stringify(repli[0] || {}));
    verifier(await page.$eval("#choix-voix", (e) => e.classList.contains("alerte")), "sans Internet → sélecteur orange");
    verifier((await page.textContent("#message")).includes("Voix naturelle indisponible"), "sans Internet → message affiché");
    await page.evaluate(() => { window.__naturellePanne = false; });
    await page.click("#relire");
    await page.waitForTimeout(300);
    verifier(!(await page.$eval("#choix-voix", (e) => e.classList.contains("alerte"))), "Internet revenu → voix naturelle de nouveau, plus d'alerte");
    // Ancien réglage v0.36/0.37 (« Denise Online (Natural) ») → voix naturelle Denise.
    await page.evaluate(() => window.__declencher("config-maj", { opacite_guide: 95, voix_guide: true, voix_nom: "Microsoft Denise Online (Natural) - French (France)" }));
    await page.click("#relire");
    await page.waitForTimeout(300);
    dits = await page.evaluate(() => window.__naturelles);
    verifier(dits[dits.length - 1].voix === "fr-FR-DeniseNeural", "ancien réglage Denise Online → voix naturelle Denise → " + dits[dits.length - 1].voix);
    await page.selectOption("#choix-voix", "Microsoft Hortense - French (France)");
    await page.waitForTimeout(300);
    const hort = await page.evaluate(() => window.__paroles.filter((p) => p.texte));
    verifier(hort[hort.length - 1].voix === "Microsoft Hortense - French (France)" && hort[hort.length - 1].texte.startsWith("Bonjour"), "voix Windows choisie à la main → utilisée");
    await page.selectOption("#choix-voix", "");
    await page.waitForTimeout(300);
    await page.screenshot({ path: CAPT + "/5c-guide-voix-liste.png" });
    await page.click("#pied button:has-text('Précédente')");
    await page.waitForTimeout(300);
    await page.click("#voix");
    await page.waitForTimeout(200);
    verifier((await page.textContent("#voix")) === "🔇", "re-clic → voix coupée");
    const rv2 = await appels(page, "reglage_voix");
    verifier(rv2.length >= 2 && rv2[rv2.length - 1].active === false, "voix coupée sauvée");
    verifier(await page.evaluate(() => window.__paroles[window.__paroles.length - 1].coupe === true), "la lecture en cours est arrêtée");
    const boutonPos = await page.$("button:has-text('3,-5'), button:has-text('[3,-5]')");
    verifier(!!boutonPos, "bouton de position [3,-5]");
    if (boutonPos) {
      await boutonPos.click();
      await page.waitForTimeout(100);
      const c = await appels(page, "copier");
      verifier(c.some((x) => x.texte === "/travel 3,-5"), "clic → « /travel 3,-5 » copié → " + JSON.stringify(c));
    }
    // Objets cités par l'objectif ou le PNJ (le jeu ne les liste pas) + dialogue repliable.
    await page.waitForTimeout(200);
    const vueAide = await page.textContent("#contenu");
    verifier(vueAide.includes("À récupérer (d'après le jeu)") && vueAide.includes("Pépite aurifère") && vueAide.includes("Phossile (Mine de Sakaï)"), "objet cité par le PNJ : affiché avec les monstres et leur zone");
    verifier(vueAide.includes("💬 Ce que dit le PNJ") && !(await page.isVisible(".pnj-texte")), "dialogue du PNJ disponible, replié par défaut");
    await page.click("details.pnj summary");
    verifier(await page.isVisible(".pnj-texte"), "clic → le dialogue du PNJ se déplie");
    await page.screenshot({ path: CAPT + "/5e-guide-aide-pnj.png", fullPage: true });
    const aide = (await page.evaluate(() => window.__aides || [])).find((x) => /paquetages/.test(x.texte));
    verifier(aide && Array.isArray(aide.sousZones) && "niveau" in aide && Array.isArray(aide.deja), "aide demandée avec le texte, les zones et le niveau de la quête");
    // Objets demandés : prérequis de la quête (butins) et objectif à fabriquer (recette).
    const avantQuete = await page.textContent("#contenu");
    verifier(avantQuete.includes("Objets à avoir sur toi") && avantQuete.includes("3 ×") && avantQuete.includes("Lâché par : Tofu · Tofu Royal"), "prérequis : objet à avoir + monstres qui le lâchent");
    await page.click("#pied button:has-text('Suivante')");
    await page.waitForTimeout(400);
    const vueObjets = await page.textContent("#contenu");
    verifier(vueObjets.includes("À avoir pour cet objectif") && vueObjets.includes("Potion de Tofu"), "objectif « apporter » : l'objet demandé est affiché sous l'étape");
    verifier(vueObjets.includes("Se fabrique : Alchimiste niv. 20") && vueObjets.includes("pour 2"), "recette : métier, niveau, pour la quantité demandée");
    verifier(vueObjets.includes("10 ×") && vueObjets.includes("Plume de Tofu") && vueObjets.includes("2 ×"), "ingrédients multipliés par la quantité (5×2 plumes, 1×2 eaux)");
    verifier(vueObjets.includes("DofusDB (LPNC-IA 1.0)"), "source DofusDB citée (LPNC-IA 1.0)");
    const nbDemandes = await page.evaluate(() => window.__detailsDemandes);
    await page.click(".recette .deplier");
    await page.waitForTimeout(200);
    verifier((await page.textContent("#contenu")).includes("Fiole vide"), "▸ recette : la recette de l'ingrédient (Eau potable) se déplie");
    await page.click(".objet-req .nom-objet:has-text('Potion de Tofu')");
    await page.waitForTimeout(100);
    verifier((await appels(page, "copier")).some((x) => x.texte === "Potion de Tofu"), "clic sur l'objet → nom copié (pour l'HDV)");
    await page.screenshot({ path: CAPT + "/5d-guide-objets.png", fullPage: true });
    await page.click("#pied button:has-text('Précédente')");
    await page.waitForTimeout(300);
    await page.click("#pied button:has-text('Suivante')");
    await page.waitForTimeout(300);
    verifier((await page.evaluate(() => window.__detailsDemandes)) === nbDemandes + 1, "détails des objets gardés en mémoire (pas redemandés au retour sur l'étape)");
    await page.click("#pied button:has-text('Précédente')");
    await page.waitForTimeout(300);
    // Parcours complet
    const parcours = await page.$("button:has-text('Parcours')");
    verifier(!!parcours, "bouton « Parcours complet »");
    if (parcours) {
      await parcours.click();
      await page.waitForTimeout(400);
      const t = await page.textContent("#contenu");
      verifier(t.includes("Premiers pas") && t.includes("au choix"), "parcours : quêtes dans l'ordre, avec « au choix »");
      await page.screenshot({ path: CAPT + "/6-guide-parcours.png", fullPage: true });
    }
    // Par zone
    await page.click("button:has-text('Revenir à la quête')");
    await page.waitForTimeout(300);
    await page.click("button:has-text('Changer de quête')");
    await page.waitForTimeout(300);
    const parZone = await page.$("button:has-text('Par zone')");
    verifier(!!parZone, "onglet « Par zone »");
    if (parZone) {
      await parZone.click();
      await page.waitForTimeout(400);
      verifier((await page.textContent("#contenu")).includes("Astrub"), "zones listées (Astrub)");
      await page.click("text=Astrub");
      await page.waitForTimeout(400);
      verifier((await page.textContent("#contenu")).includes("Le Tofu perdu"), "quêtes de la zone Astrub");
      await page.screenshot({ path: CAPT + "/7-guide-zone.png", fullPage: true });
    }
    // Dofus
    await page.click("button:has-text('Zones')");
    await page.waitForTimeout(300);
    await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Dofus"); if (b) b.click(); });
    await page.waitForTimeout(500);
    const tDofus = await page.textContent("#contenu");
    verifier(tDofus.includes("Ocre") && tDofus.includes("Turquoise"), "guides des Dofus listés");
    await page.screenshot({ path: CAPT + "/8-guide-dofus.png", fullPage: true });
    // Quêtes d'événements (Histoire de Zabelle)
    await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "⏳ Événements"); if (b) b.click(); });
    await page.waitForTimeout(400);
    const tZab = await page.textContent("#contenu");
    verifier(tZab.includes("BARLEY") && tZab.includes("CORN") && tZab.includes("Une terre, une reine"), "Zabelle : chapitres et codes listés");
    verifier(tZab.includes("source unique") && tZab.includes("Costume de Welsh"), "Zabelle : fiabilité et succès affichés");
    verifier(tZab.includes("Événement saisonnier – jusqu'au 31 décembre"), "Zabelle : bandeau « événement saisonnier » avec la date de fin");
    verifier((await page.$$(".zabelle-ligne")).length === 12, "Zabelle : 12 chapitres");
    await page.screenshot({ path: CAPT + "/8-guide-evenements.png", fullPage: true });
    await page.click("button.zabelle-code:has-text('MALT')");
    await page.waitForTimeout(250);
    verifier((await page.textContent("#message")).includes("MALT"), "Zabelle : copie du code annoncée");
    verifier(!!(await page.$(".zabelle-ligne button.lien:has-text('Les bois du couronnement')")), "Zabelle : chaque quête est cliquable");
    await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Dofus"); if (b) b.click(); });
    await page.waitForTimeout(500);
    await page.click("text=Dofus Ocre");
    await page.waitForTimeout(500);
    const tOcre = await page.textContent("#contenu");
    verifier(tOcre.includes("Antre du Kralamoure") || tOcre.includes("Succès"), "fiche du Dofus Ocre (succès / donjon)");
    const archidex = await page.$("button:has-text('Archidex')");
    verifier(!!archidex, "bouton « Ouvrir l'Archidex »");
    if (archidex) {
      await archidex.click();
      await page.waitForTimeout(500);
      verifier((await page.textContent("#contenu")).includes("Bouftou le Hargneux"), "Archidex : archimonstres listés");
      await page.screenshot({ path: CAPT + "/9-guide-archidex.png", fullPage: true });
    }
    // Filtre de l'Archidex
    if (archidex) {
      await page.fill("input[type=search]", "astrub");
      await page.waitForTimeout(200);
      const lignes = await page.$$eval(".archi-ligne .nom", (l) => l.map((n) => n.textContent));
      verifier(JSON.stringify(lignes) === JSON.stringify(["Tofu le Rapide"]), "Archidex filtré par zone « astrub »");
    }
    // Contrôle des positions
    await page.click("#pied button");
    await page.waitForTimeout(300);
    await page.click("button:has-text('Changer de quête')");
    await page.waitForTimeout(300);
    await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Rechercher"); if (b) b.click(); });
    await page.waitForTimeout(300);
    const ctrl = await page.$("button:has-text('Contrôler les positions')");
    if (ctrl) {
      await ctrl.click();
      await page.waitForTimeout(300);
      const lancer = await page.$("button:has-text('Lancer'), button:has-text('Contrôler'), button:has-text('Vérifier')");
      if (lancer) { await lancer.click(); await page.waitForTimeout(500); }
      verifier((await appels(page, "verifier_positions")).length === 1, "contrôle des positions lancé");
      await page.screenshot({ path: CAPT + "/10-guide-controle.png", fullPage: true });
    } else verifier(false, "bouton « Contrôler les positions »");
    await page.evaluate(() => window.__declencher("perso-actif", "Eni"));
    await page.waitForTimeout(200);
    verifier((await page.textContent("#perso")) === "Eni", "le guide suit le changement de perso (Eni)");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Chasse ----------
  console.log("Chasse au trésor");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "chasse.html", { width: 380, height: 620 });
    await page.waitForTimeout(400);
    verifier((await page.textContent("#contenu")).includes("179 indices du jeu"), "base des indices du jeu chargée (179)");
    await page.fill("#dx", "-25");
    await page.fill("#dy", "-36");
    await page.click("button:has-text('Commencer')");
    await page.waitForTimeout(300);
    await page.click("button.fleche:has-text('droite')");
    await page.waitForTimeout(300);
    await page.fill("#indice", "theiere");
    await page.waitForTimeout(600);
    const r = (await appels(page, "resoudre_indice")).pop();
    verifier(r && r.x === -25 && r.y === -36 && r.direction === "droite", "résolution demandée avec la bonne position et direction → " + JSON.stringify(r));
    const rep = await page.textContent("#rep");
    verifier(rep.includes("2 cartes") && rep.includes("[-23,-36]"), "réponse : 2 cartes [-23,-36]");
    const ch = await page.evaluate(() => JSON.parse(localStorage.getItem("carte-chasse") || "null"));
    verifier(ch && JSON.stringify(ch.depart) === "[-25,-36]" && JSON.stringify(ch.candidats) === "[[-23,-36],[-20,-36]]", "cartes candidates envoyées à la mini-map → " + JSON.stringify(ch));
    await page.screenshot({ path: CAPT + "/11-chasse-indice.png", fullPage: true });
    await page.click("#rep button:has-text('Copier /travel')");
    await page.waitForTimeout(100);
    verifier((await appels(page, "copier")).some((x) => x.texte === "/travel -23 -36"), "/travel de l'indice copié");
    await page.click("button:has-text(\"C'est bon\")");
    await page.waitForTimeout(300);
    verifier((await page.textContent("#contenu")).includes("[-23,-36]"), "position avancée sur l'indice trouvé");
    const ch2 = await page.evaluate(() => JSON.parse(localStorage.getItem("carte-chasse") || "null"));
    verifier(ch2 && JSON.stringify(ch2.depart) === "[-23,-36]" && ch2.candidats.length === 0, "indice validé : la mini-map montre le nouveau départ");
    // indice inconnu
    await page.click("button.fleche:has-text('haut')");
    await page.waitForTimeout(200);
    await page.fill("#indice", "zzz");
    await page.waitForTimeout(600);
    verifier((await page.textContent("#rep")).includes("pas encore dans ta base"), "indice inconnu : proposition de le noter");
    await page.screenshot({ path: CAPT + "/12-chasse-inconnu.png", fullPage: true });
    // Mes indices
    await page.click(".onglet[data-onglet=base]");
    await page.waitForTimeout(300);
    verifier((await page.textContent("#contenu")).includes("Ancre dorée"), "onglet « Mes indices » : base perso");
    await page.screenshot({ path: CAPT + "/13-chasse-base.png", fullPage: true });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Minuteurs (fenêtre principale) ----------
  console.log("Minuteurs");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 900 });
    await onglet(page, "outils");
    await page.waitForTimeout(500);
    verifier((await page.textContent("#minu-liste")).includes("Aucun minuteur"), "liste vide au départ");
    verifier((await page.textContent("#minu-modeles")).includes("Enclos · 12 h"), "modèle Enclos 12 h proposé");
    const durees = await page.evaluate(() => ["12h", "1h30", "45min", "45", "1:30", "90s", "2j", "1.5h", "abc", "1:75"].map(Minuteurs.lireDuree));
    verifier(JSON.stringify(durees.slice(0, 8)) === JSON.stringify([43200, 5400, 2700, 2700, 5400, 90, 172800, 5400]) && Number.isNaN(durees[8]) && Number.isNaN(durees[9]), "durées comprises (12h, 1h30, 45min, 45, 1:30, 90s, 2j, 1.5h) et refusées (abc, 1:75) : " + JSON.stringify(durees));
    await page.click("#minu-modeles button:has-text('Enclos')");
    verifier((await page.inputValue("#minu-nom")) === "Enclos" && (await page.inputValue("#minu-duree")) === "12h", "un modèle remplit le formulaire");
    await page.fill("#minu-nom", "Enclos Cra");
    await page.selectOption("#minu-perso", "Cra");
    await page.check("#minu-repete");
    await page.click("#minu-lancer");
    await page.waitForTimeout(150);
    const cree = (await appels(page, "creer_minuteur"))[0];
    verifier(cree && cree.dureeS === 43200 && cree.perso === "Cra" && cree.repete === true && cree.son === true, "Lancer envoie nom, 12 h, perso, répétition, son");
    const txt = await page.textContent("#minu-liste");
    verifier(txt.includes("Enclos Cra · Cra") && /11 h 59|12 h 00/.test(txt), "minuteur affiché avec le temps restant (≈ 12 h)");
    verifier((await page.textContent("#minu-resume")).includes("prochain : Enclos Cra"), "résumé du prochain minuteur");
    await page.fill("#minu-nom", "Craft");
    await page.fill("#minu-duree", "bientôt");
    await page.press("#minu-duree", "Enter");
    verifier((await page.textContent("#message")).includes("Durée non comprise") && (await appels(page, "creer_minuteur")).length === 1, "durée illisible refusée avec un message");
    await page.fill("#minu-duree", "3s");
    await page.press("#minu-duree", "Enter");
    await page.waitForTimeout(150);
    verifier((await page.$$(".minu")).length === 2, "deuxième minuteur (3 s) créé à l'Entrée");
    await page.click('.minu:has-text("Enclos Cra") button[title="Pause"]');
    await page.waitForTimeout(100);
    verifier((await page.textContent('.minu:has-text("Enclos Cra") .reste')).startsWith("⏸"), "pause affichée");
    await page.click('.minu:has-text("Enclos Cra") button[title="Reprendre"]');
    await page.waitForTimeout(100);
    const avant = await page.textContent('.minu:has-text("Craft") .reste');
    await page.waitForTimeout(2100);
    const apres = await page.textContent('.minu:has-text("Craft") .reste');
    verifier(avant !== apres, "le temps restant avance chaque seconde (" + avant + " → " + apres + ")");
    await page.evaluate(() => {
      const m = window.__minuteurs.find((x) => x.nom === "Craft");
      m.fini = true; m.fin_ms = null; m.fini_a = Date.now();
      window.__declencher("minuteurs-maj", JSON.parse(JSON.stringify(window.__minuteurs)));
      window.__declencher("minuteur-fini", [m]);
    });
    await page.waitForTimeout(100);
    verifier((await page.textContent("#message")).includes("Fini : Craft"), "message « Fini : Craft »");
    verifier((await page.textContent(".minu.fini")).includes("Fini ✓"), "ligne du minuteur fini mise en avant");
    await page.screenshot({ path: CAPT + "/8-minuteurs.png", clip: await (await page.$("#section-minuteurs")).boundingBox() });
    await page.click('.minu:has-text("Craft") button[title="Supprimer ce minuteur"]');
    verifier((await page.$$(".minu")).length === 2, "un seul clic ne supprime pas");
    await page.click('.minu:has-text("Craft") button[title="Supprimer ce minuteur"]');
    await page.waitForTimeout(100);
    verifier((await page.$$(".minu")).length === 1, "deuxième clic : supprimé");
    verifier(erreurs.length === 0, "aucune erreur JS (minuteurs)" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Archives des minuteurs ----------
  console.log("Archives des minuteurs");
  {
    const H = 3600000, t0 = Date.now() - 3 * 24 * H;
    const depart = [
      { id: 1, nom: "Donjon Bouftou", categorie: "donjon", perso: "Cra", duree_s: 2700, duree_reelle_s: 1260, debut_ms: t0, fin_ms: t0 + 1260000, issue: "arrete" },
      { id: 2, nom: "Donjon Bouftou", categorie: "donjon", perso: "Cra", duree_s: 2700, duree_reelle_s: 1080, debut_ms: t0 + H, fin_ms: t0 + H + 1080000, issue: "arrete" },
      { id: 3, nom: "Enclos", categorie: "enclos", perso: "Eni", duree_s: 43200, duree_reelle_s: 43200, debut_ms: t0 - 43200000, fin_ms: t0, issue: "fini" },
      { id: 4, nom: "Craft", categorie: "craft", perso: "", duree_s: 3600, duree_reelle_s: 3600, debut_ms: t0 - 2 * H, fin_ms: t0 - H, issue: "fini" },
    ];
    const contexte = await navigateur.newContext({ viewport: { width: 800, height: 1000 }, locale: "fr-FR" });
    const page = await contexte.newPage();
    const erreurs = [];
    page.on("pageerror", (e) => erreurs.push("pageerror: " + e.message));
    page.on("console", (m) => { if (m.type() === "error") erreurs.push("console: " + m.text()); });
    await page.addInitScript({ content: "window.__archivesDepart = " + JSON.stringify(depart) + "; window.__minuteursDepart = [{ id: 1, nom: 'Donjon Bouftou', duree_s: 2700, categorie: 'donjon', perso: 'Cra', repete: false, son: true, fin_ms: Date.now() + 2700000 - 900000, reste_ms: null, fini: false, fini_a: null }];" });
    await page.addInitScript({ content: "if (!localStorage.getItem('rubriques-ouvertes')) localStorage.setItem('rubriques-ouvertes', '\"*\"');" });
    await page.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus, evenements })});` });
    await page.goto("file://" + path.join(UI, "index.html"));
    await page.waitForTimeout(700);
    verifier((await page.textContent("#minu-modeles")).includes("Donjon · 45 min"), "modèle Donjon proposé");
    verifier((await page.textContent("#minu-archives-bouton")).includes("(4)"), "bouton Archives avec le nombre (4)");
    verifier(await page.$eval("#minu-archives", (e) => e.hidden), "archives fermées au départ");
    await onglet(page, "outils");
    await page.click("#minu-archives-bouton");
    await page.waitForTimeout(100);
    verifier((await page.$$(".minu-arch")).length === 4, "4 lignes d'archives affichées");
    verifier((await page.textContent(".minu-arch")).includes("Donjon Bouftou · Cra"), "la plus récente en premier (Donjon Bouftou · Cra)");
    // Arrêter le donjon en cours : il part dans les archives avec le temps passé (≈ 15 min).
    await page.click('.minu:has-text("Donjon Bouftou") button[title^="Arrêter"]');
    await page.waitForTimeout(150);
    verifier((await page.$$(".minu-arch")).length === 5, "arrêter un minuteur en route l'ajoute aux archives");
    const premiere = await page.textContent(".minu-arch");
    verifier(premiere.includes("15 min / 45 min"), "durée réelle / prévue affichée (15 min / 45 min) : " + premiere);
    // Filtre par type et par perso + bilan.
    await page.selectOption("#minu-arch-cat", "donjon");
    await page.waitForTimeout(100);
    verifier((await page.$$(".minu-arch")).length === 3, "filtre Donjon : 3 lignes");
    const bilan = await page.textContent(".minu-arch-bilan");
    verifier(bilan.includes("3 lignes") && bilan.includes("plus rapide 15 min"), "bilan des runs (nombre, plus rapide) : " + bilan);
    await page.selectOption("#minu-arch-cat", "");
    await page.selectOption("#minu-arch-perso", "Eni");
    await page.waitForTimeout(100);
    verifier((await page.$$(".minu-arch")).length === 1 && (await page.textContent(".minu-arch")).includes("Enclos"), "filtre perso Eni : seulement l'enclos");
    await page.selectOption("#minu-arch-perso", "*");
    await page.waitForTimeout(100);
    await page.screenshot({ path: CAPT + "/20-minuteurs-archives.png", clip: await (await page.$("#section-minuteurs")).boundingBox() });
    // Suppression en lot : cocher 2 lignes, double clic.
    await page.check('.minu-arch[data-id="3"] input[type=checkbox]');
    await page.check('.minu-arch[data-id="4"] input[type=checkbox]');
    verifier((await page.textContent("#minu-arch-suppr")).includes("(2)"), "sélection comptée (2)");
    await page.click("#minu-arch-suppr");
    verifier((await page.$$(".minu-arch")).length === 5, "un seul clic ne supprime pas le lot");
    await page.click("#minu-arch-suppr");
    await page.waitForTimeout(150);
    const sup = (await appels(page, "supprimer_archives"))[0];
    verifier(sup && JSON.stringify(sup.ids.sort()) === "[3,4]" && (await page.$$(".minu-arch")).length === 3, "deux clics : les 2 archives cochées supprimées");
    // Relancer depuis une archive.
    await page.click('.minu-arch[data-id="1"] button[title="Relancer ce minuteur"]');
    await page.waitForTimeout(150);
    const rel = (await appels(page, "creer_minuteur"))[0];
    verifier(rel && rel.nom === "Donjon Bouftou" && rel.dureeS === 2700 && rel.perso === "Cra" && rel.categorie === "donjon", "↻ relance le minuteur avec son nom, sa durée et son perso");
    verifier((await page.$$(".minu")).length === 2, "le minuteur relancé apparaît dans la liste");
    // Ranger un minuteur actif dans les archives.
    const avant = (await page.$$(".minu-arch")).length;
    await page.locator('.minu:has-text("Donjon Bouftou")').first().locator('button[title^="Ranger"]').click();
    await page.waitForTimeout(150);
    verifier((await page.$$(".minu-arch")).length === avant + 1, "🗄 range un minuteur dans les archives");
    // Tout effacer.
    await page.click("#minu-arch-vider");
    await page.click("#minu-arch-vider");
    await page.waitForTimeout(150);
    verifier((await page.textContent("#minu-archives")).includes("Rien pour l'instant") && !(await page.textContent("#minu-archives-bouton")).includes("("), "Tout effacer vide les archives");
    verifier(erreurs.length === 0, "aucune erreur JS (archives)" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Alerte de minuteur ----------
  console.log("Alerte de minuteur");
  {
    const contexte = await navigateur.newContext({ viewport: { width: 320, height: 150 }, locale: "fr-FR" });
    const page = await contexte.newPage();
    const erreurs = [];
    page.on("pageerror", (e) => erreurs.push("pageerror: " + e.message));
    page.on("console", (m) => { if (m.type() === "error") erreurs.push("console: " + m.text()); });
    // Un minuteur fini pendant que Kompagnon était fermé : affiché dès l'ouverture.
    await page.addInitScript({ content: "window.__minuteursDepart = [{ id: 1, nom: 'Enclos Cra', duree_s: 43200, categorie: 'enclos', perso: 'Cra', repete: true, son: true, fin_ms: Date.now() + 43000000, reste_ms: null, fini: true, fini_a: Date.now() - 60000 }, { id: 2, nom: 'Craft', duree_s: 3600, categorie: 'craft', perso: '', repete: false, son: true, fin_ms: Date.now() + 999999, reste_ms: null, fini: false, fini_a: null }];" });
    await page.addInitScript({ content: "if (!localStorage.getItem('rubriques-ouvertes')) localStorage.setItem('rubriques-ouvertes', '\"*\"');" });
    await page.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus, evenements })});` });
    await page.goto("file://" + path.join(UI, "alerte.html"));
    await page.waitForTimeout(400);
    const txt = await page.textContent("#liste");
    verifier(txt.includes("Enclos Cra · Cra") && txt.includes("reparti (12 h)") && !txt.includes("Craft"), "alerte : seul le minuteur fini est montré, avec « reparti »");
    await page.screenshot({ path: CAPT + "/9-alerte.png" });
    await page.evaluate(() => {
      const m = window.__minuteurs.find((x) => x.id === 2);
      m.fini = true; m.fin_ms = null; m.fini_a = Date.now();
      window.__declencher("minuteur-fini", [m]);
      window.__declencher("minuteurs-maj", JSON.parse(JSON.stringify(window.__minuteurs)));
    });
    await page.waitForTimeout(100);
    verifier((await page.evaluate(() => window.__carillons || 0)) === 1, "un carillon quand un minuteur finit");
    verifier((await page.$$(".fini")).length === 2, "les deux minuteurs finis sont listés");
    await page.click('.fini:has-text("Craft") button:has-text("+5 min")');
    await page.waitForTimeout(100);
    verifier((await appels(page, "action_minuteur")).some((a) => a.id === 2 && a.action === "rappel"), "+5 min envoie un rappel");
    await page.click("#tout-ok");
    await page.waitForTimeout(150);
    verifier((await page.evaluate(() => window.__alerteCachee || 0)) >= 1, "Tout OK cache l'alerte");
    verifier(erreurs.length === 0, "aucune erreur JS (alerte)" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Carnet PL ----------
  console.log("Carnet PL");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "pl.html", { width: 380, height: 600 });
    await page.waitForTimeout(400);
    const t = await page.textContent("#cadre");
    verifier(t.length > 50, "carnet PL affiché");
    await page.screenshot({ path: CAPT + "/14-pl.png", fullPage: true });
    const dernier = () => page.evaluate(() => { const l = window.__appels.filter((a) => a[0] === "ecrire_pl"); return l.length ? l[l.length - 1][1].carnet : null; });
    verifier(await page.isVisible("button.onglet:has-text('Je PL')") && await page.isVisible("button.onglet:has-text('On me PL')"), "onglets « Je PL » et « On me PL »");
    // Je PL : démarrer, ajouter des clients au clavier, compter un combat.
    await page.fill("input[placeholder*='250k']", "300k");
    await page.press("input[placeholder*='250k']", "Enter");
    for (const [n, c] of [["Bobby", "5"], ["Zaza", "2"]]) { await page.fill("#ajout-nom", n); await page.fill(".nb-combats", c); await page.press("#ajout-nom", "Enter"); await page.waitForTimeout(80); }
    verifier((await page.$$(".ligne-bloc")).length === 2, "deux clients ajoutés à la suite au clavier");
    verifier(await page.evaluate(() => document.activeElement.id === "ajout-nom"), "le champ pseudo garde la main pour enchaîner");
    await page.click("#barre-bas .geant");
    let c = await dernier();
    verifier(c.session.combats === 1 && c.session.clients.every((x) => x.faits === 1), "gros bouton du bas : combat compté pour tous");
    await page.click(".ligne:has-text('Zaza')");
    await page.click(".fiche >> text=✎ Modifier");
    await page.fill(".edition input[data-cle='nom']", "Zazou");
    await page.fill(".edition input[data-cle='achetes']", "4");
    await page.fill(".edition input[data-cle='paye']", "600k");
    await page.click(".edition >> text=Enregistrer");
    c = await dernier();
    const z = c.session.clients.find((x) => x.nom === "Zazou");
    verifier(z && z.achetes === 4 && z.paye === 600000, "fiche client : pseudo, combats et montant payé modifiables");
    await page.screenshot({ path: CAPT + "/14-pl.png" });
    await page.click("#barre-bas .carre");
    c = await dernier();
    verifier(c.session.clients.some((x) => x.nom === "Zaza"), "↶ annule la modification");
    // On me PL : nouveau suivi, compter au clavier, archiver, reprendre.
    await page.click("button.onglet:has-text('On me PL')");
    await page.fill(".edition input[data-cle='pleur']", "Xelor-du-36");
    await page.fill(".edition input[data-cle='promis']", "2");
    await page.click(".chip:has-text('Cra')");
    await page.click(".edition >> text=Enregistrer");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Control+Enter");
    c = await dernier();
    let s = c.suivis[0];
    verifier(s && s.faits === 2 && s.persos.includes("Cra"), "On me PL : perso noté, Ctrl+Entrée compte les combats");
    await page.screenshot({ path: CAPT + "/15-pl-suivi.png" });
    await page.click(".ligne:has-text('Xelor-du-36')");
    await page.click(".fiche >> text=Archiver");
    c = await dernier();
    verifier(c.suivis[0].termine === true, "un PL reçu peut être archivé");
    await page.click("button.replier");
    await page.click(".archive >> text=Reprendre");
    c = await dernier();
    verifier(c.suivis[0].termine === false, "un PL archivé peut être repris");
    // Chrono de run : lancer, compter les combats, finir, record, historique par groupe.
    await page.click("button.onglet:has-text('Je PL')");
    verifier((await page.textContent(".chrono")).includes("Chronomètre tes runs"), "chrono proposé sous le bandeau du PL");
    await page.click(".chrono button:has-text('Chrono')");
    c = await dernier();
    verifier(c.chrono && c.chrono.groupe === c.session.nom && c.chrono.combats0 === c.session.combats, "▶ Chrono : départ enregistré (survit à une fermeture)");
    const t0 = await page.textContent("#chrono-temps");
    await page.waitForTimeout(2100);
    verifier(t0 !== (await page.textContent("#chrono-temps")), "le chrono avance chaque seconde (" + t0 + ")");
    await page.click("#barre-bas .geant");
    await page.waitForTimeout(150);
    verifier((await page.textContent(".chrono")).includes("1 combat"), "les combats de la run sont comptés");
    // Run de 9 min 30.
    await page.evaluate(() => { carnet.chrono.debut = Date.now() - 570000; });
    await page.click(".chrono button:has-text('Fin de run')");
    c = await dernier();
    const runs1 = c.runs[c.session.nom];
    verifier(!c.chrono && runs1.length === 1 && Math.abs(runs1[0].duree - 570000) < 3000 && runs1[0].combats === 1, "■ Fin de run : temps et combats gardés pour ce PL");
    // Deuxième run plus rapide : record.
    await page.click(".chrono button:has-text('Chrono')");
    await page.evaluate(() => { carnet.chrono.debut = Date.now() - 480000; });
    await page.click(".chrono button:has-text('Fin de run')");
    await page.waitForTimeout(150);
    verifier((await page.textContent("#message")).includes("Nouveau record : 8:00"), "nouveau record annoncé");
    verifier((await page.textContent(".chrono")).includes("record 8:00") && (await page.textContent(".chrono")).includes("2 runs"), "record et nombre de runs sous le bandeau");
    // Un chrono lancé par erreur (moins de 5 s) n'est pas gardé.
    await page.click(".chrono button:has-text('Chrono')");
    await page.click(".chrono button:has-text('Fin de run')");
    verifier((await dernier()).runs[c.session.nom].length === 2, "un chrono de moins de 5 s n'est pas gardé");
    await page.click("button.onglet:has-text('Historique')");
    const h = await page.textContent("#contenu");
    verifier(h.includes("Temps des runs") && h.includes("record 8:00") && h.includes("moy. 8:45"), "historique : temps des runs par groupe (record, moyenne)");
    await page.screenshot({ path: CAPT + "/16-pl-runs.png" });
    // Ctrl+Entrée dans la calculatrice ne compte rien.
    await page.click("button.onglet:has-text('Calcul')");
    const avant = (await dernier()).session.combats;
    await page.keyboard.press("Control+Enter");
    verifier((await dernier()).session.combats === avant, "Ctrl+Entrée ne compte pas de combat depuis la calculatrice");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Checklist du jour ----------
  console.log("Checklist du jour");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 900 });
    await onglet(page, "journee");
    await page.waitForTimeout(600);
    const dernier = async () => { const l = await appels(page, "ecrire_donnees"); const c = l.filter((a) => a.nom === "checklist"); return c.length ? c[c.length - 1].valeur : null; };
    const entetes = await page.$$eval(".ck-nom", (e) => e.map((x) => x.textContent));
    verifier(entetes.join(",") === "Cra,Eni,Enu", "une colonne par perso de la team (Cra, Eni, Enu)");
    const lignes = await page.$$eval(".ck-tache", (e) => e.map((x) => x.textContent));
    verifier(lignes.length === 4 && lignes[0].includes("Almanax") && lignes[1].includes("Kolizéum") && lignes[2].includes("Quêtes répétables"), "tâches de base : Almanax, Kolizéum, quêtes répétables, chasse");
    verifier(lignes[0].includes("7 × Plume de Tofu"), "l'offrande de l'almanax s'affiche à côté de la tâche");
    let c = await dernier();
    verifier(c && /^\d{4}-\d{2}-\d{2}$/.test(c.jour), "checklist.json créé avec le jour courant");
    await page.click("button[aria-label='Almanax pour Cra']");
    c = await dernier();
    verifier(c.fait.Cra.includes("almanax"), "un clic coche l'Almanax de Cra (enregistré)");
    verifier((await page.textContent(".ck-perso:nth-child(2) .ck-prog")) === "1/4", "Cra : 1/4");
    await page.click("button[aria-label='Kolizéum pour Enu']", { button: "right" });
    c = await dernier();
    verifier(c.taches.find((t) => t.id === "koli").exclus.includes("Enu"), "clic droit : Kolizéum « pas pour Enu »");
    verifier((await page.textContent(".ck-perso:nth-child(4) .ck-prog")) === "0/3", "Enu : la tâche exclue ne compte plus (0/3)");
    await page.click(".ck-perso:nth-child(4) .ck-entete");
    c = await dernier();
    verifier(c.fait.Enu.length === 3 && !c.fait.Enu.includes("koli"), "clic sur le nom : toute la colonne d'Enu cochée");
    verifier((await page.textContent(".ck-perso:nth-child(4) .ck-prog")).includes("fini"), "Enu affiché « ✓ fini »");
    verifier((await page.textContent("#message")).includes("Enu a bouclé sa journée"), "message « a bouclé sa journée »");
    // Gérer les tâches : ajout, masquage.
    await page.click("#checklist-gerer");
    await page.fill("#checklist-nouvelle", "Donjon du jour");
    await page.press("#checklist-nouvelle", "Enter");
    c = await dernier();
    verifier(c.taches.some((t) => t.nom === "Donjon du jour" && !t.base), "tâche perso ajoutée");
    verifier((await page.$$(".ck-tache")).length === 5, "la nouvelle tâche apparaît dans le tableau");
    await page.uncheck(".ck-ligne-gestion:has-text('Chasse au trésor') input");
    c = await dernier();
    verifier(c.taches.find((t) => t.id === "chasse").active === false && (await page.$$(".ck-tache")).length === 4, "tâche de base masquée");
    verifier((await page.$$(".ck-ligne-gestion:has-text('Almanax') button[title='Supprimer cette tâche']")).length === 0, "les tâches de base ne se suppriment pas");
    await page.screenshot({ path: CAPT + "/18-checklist-gestion.png", fullPage: true });
    await page.selectOption("#checklist-remise", "paris");
    c = await dernier();
    verifier(c.remise === "paris" && c.fait.Cra.includes("almanax"), "remise heure de Paris : les cases du jour sont gardées");
    // Tâches de la semaine : remise le jour choisi (ici dans 3 jours), comptes à rebours.
    const jourHebdo = String((new Date().getDay() + 3) % 7);
    await page.selectOption("#checklist-remise-hebdo", jourHebdo);
    await page.fill("#checklist-nouvelle", "Donjon de guilde");
    await page.selectOption("#checklist-nouvelle-frequence", "semaine");
    await page.press("#checklist-nouvelle", "Enter");
    c = await dernier();
    verifier(c.remiseHebdo === Number(jourHebdo) && c.taches.some((t) => t.nom === "Donjon de guilde" && t.frequence === "semaine"), "tâche « chaque semaine » ajoutée, remise hebdo réglée");
    verifier((await page.textContent(".ck-semaine-titre")).includes("Cette semaine") && (await page.$$(".ck-hebdo")).length === 1, "section « 🗓 Cette semaine » avec la tâche");
    await page.click("button[aria-label='Donjon de guilde pour Cra']");
    c = await dernier();
    verifier((c.faitSemaine.Cra || []).length === 1 && !(c.fait.Cra || []).some((id) => c.taches.find((t) => t.id === id && t.frequence === "semaine")), "cochée dans la semaine (pas dans le jour)");
    verifier((await page.textContent(".ck-perso:nth-child(2) .ck-prog")) === "1/4", "les tâches de la semaine ne comptent pas dans « journée bouclée »");
    const resets = await page.textContent("#checklist-resets");
    verifier(/jour : .+ · semaine : [123] j/.test(resets), "comptes à rebours du jour et de la semaine → " + resets);
    await page.click("#checklist-gerer");
    await page.locator("#section-checklist").screenshot({ path: CAPT + "/18-checklist.png" });
    // Lendemain : tout se décoche, hier part dans l'historique, la série d'Enu continue.
    const jour = c.jour;
    await page.evaluate(() => { const d = new Date(); window.__maintenant = () => new Date(d.getTime() + 26 * 3600 * 1000); });
    verifier(await page.evaluate(() => window.__checklist.remiseAZeroSiBesoin()), "nouveau jour détecté");
    c = await dernier();
    verifier(c.jour !== jour && Object.keys(c.fait).length === 0, "le lendemain tout est décoché");
    verifier(c.historique[jour] && c.historique[jour].Enu[0] === c.historique[jour].Enu[1] - 1, "le bilan d'hier est gardé dans l'historique");
    verifier(await page.evaluate(() => !window.__checklist.remiseAZeroSiBesoin()), "pas de 2e remise à zéro le même jour");
    verifier((c.faitSemaine.Cra || []).length === 1, "le lendemain, la tâche de la semaine reste cochée");
    await page.evaluate(() => { const d = new Date(); window.__maintenant = () => new Date(d.getTime() + 4 * 24 * 3600 * 1000); });
    verifier(await page.evaluate(() => window.__checklist.remiseAZeroSiBesoin()), "jour de la remise hebdo passé → remise");
    c = await dernier();
    verifier(Object.keys(c.faitSemaine).length === 0, "après la remise hebdo, les tâches de la semaine sont décochées");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Gardien, temps de jeu, anti-veille, pense-bêtes ----------
  console.log("Gardien, temps de jeu, anti-veille, pense-bêtes");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 900 });
    await page.waitForTimeout(600);
    const derniersReglages = async () => { const l = await appels(page, "reglage_surveillance"); return l[l.length - 1]; };
    await onglet(page, "equipe");
    // Gardien (onglet Équipe)
    verifier(await page.isVisible("#section-gardien"), "gardien dans l'onglet Team");
    verifier(await page.isChecked("#garde-deco"), "gardien activé par défaut");
    await page.evaluate(() => window.__declencher("garde-alerte", { perso: "Eni", raison: "deconnecte", heure: "14:32", phrase: "Attention, Eni est déconnecté.", retour: false }));
    await page.waitForTimeout(60);
    const nat = await page.evaluate(() => window.__naturelles.map((n) => n.texte));
    verifier(nat.includes("Attention, Eni est déconnecté."), "l'alerte est dite à voix haute");
    verifier((await page.textContent("#message")).includes("Eni s'est déconnecté"), "message « Eni s'est déconnecté »");
    await page.evaluate(() => { window.__alertesGarde = [
      { perso: "Eni", raison: "deconnecte", heure: "14:35", phrase: "Eni est de retour.", retour: true },
      { perso: "Eni", raison: "deconnecte", heure: "14:32", phrase: "", retour: false },
      { perso: "Enu", raison: "fermee", heure: "14:10", phrase: "", retour: false }]; });
    await page.evaluate(() => window.__surveillance.charger());
    await page.waitForTimeout(60);
    const garde = await page.$$eval(".garde-ligne", (e) => e.map((x) => x.textContent));
    verifier(garde.length === 3 && garde[0].includes("Eni est de retour") && garde[2].includes("fenêtre de Enu s'est fermée"), "historique du gardien (retour, déco, fenêtre fermée)");
    // Alertes sur le téléphone (ntfy).
    verifier(await page.isVisible("#section-notif") && (await page.inputValue("#notif-sujet")) === "" && await page.isChecked("#notif-deco") && !(await page.isChecked("#notif-tour")), "téléphone : coupé par défaut (sujet vide), déco cochée, tours décochés");
    await page.click("#notif-tester");
    verifier((await page.textContent("#message")).includes("Crée ou tape"), "Tester sans sujet → « crée d'abord un sujet »");
    await page.click("#notif-generer");
    await page.waitForTimeout(100);
    const sujet = await page.inputValue("#notif-sujet");
    let rn = await appels(page, "reglage_notif");
    verifier(/^kompagnon-[a-z0-9]{12}$/.test(sujet) && rn.length === 1 && rn[0].sujet === sujet, "🎲 créer → sujet au hasard enregistré → " + sujet);
    await page.click("#notif-tester");
    await page.waitForTimeout(100);
    verifier((await page.evaluate(() => window.__notifTest)) === sujet && (await page.textContent("#message")).includes("téléphone"), "▶ Tester → message d'essai envoyé au sujet");
    await page.check("#notif-tour");
    await page.selectOption("#notif-absent", "5");
    await page.waitForTimeout(100);
    rn = await appels(page, "reglage_notif");
    verifier(rn[rn.length - 1].tour === true && rn[rn.length - 1].absentMin === 5, "tours sur le téléphone après 5 min sans toucher au PC");
    await page.fill("#notif-sujet", "pas bon");
    await page.dispatchEvent("#notif-sujet", "change");
    verifier((await page.textContent("#message")).includes("Sujet invalide"), "sujet avec espace refusé");
    await page.locator("#section-notif").screenshot({ path: CAPT + "/21-notif-telephone.png" });
    await page.locator("#section-gardien").screenshot({ path: CAPT + "/21-gardien.png" });
    await page.click("#garde-effacer");
    await page.waitForTimeout(60);
    verifier((await page.$$(".garde-ligne")).length === 0 && await page.isHidden("#garde-effacer"), "« Effacer » vide l'historique");
    await page.uncheck("#garde-deco");
    verifier((await derniersReglages()).garde === false, "gardien coupé (enregistré tout de suite)");
    // Pense-bêtes (onglet Team)
    verifier((await page.$$(".note-bouton")).length === 3, "un bouton 📝 par perso connecté");
    await page.click("button[aria-label='Pense-bête de Cra']");
    await page.fill(".note-perso input", "Finir la quête du Turquoise");
    await page.press(".note-perso input", "Enter");
    await page.waitForTimeout(60);
    let notes = (await appels(page, "ecrire_donnees")).filter((a) => a.nom === "notes");
    verifier(notes.length && notes[notes.length - 1].valeur.cra.texte === "Finir la quête du Turquoise", "pense-bête de Cra enregistré (notes-persos.json)");
    verifier((await page.textContent(".note-perso .note-texte")) === "Finir la quête du Turquoise" && (await page.textContent(".note-date")).includes("aujourd'hui"), "la note s'affiche sous Cra, datée");
    verifier(await page.evaluate(() => document.querySelector(".note-bouton").classList.contains("pleine")), "bouton 📝 allumé quand il y a une note");
    // La team se redessine pendant la frappe : le texte n'est pas perdu.
    await page.click("button[aria-label='Pense-bête de Eni']");
    await page.type(".note-perso.edition input", "Vendre les");
    await page.evaluate(() => window.__declencher("perso-actif", "Eni"));
    await page.waitForTimeout(30);
    await page.type(".note-perso.edition input", " ressources");
    verifier((await page.inputValue(".note-perso.edition input")) === "Vendre les ressources", "frappe conservée si la team se redessine");
    await page.press(".note-perso.edition input", "Enter");
    await page.waitForTimeout(250); await page.locator("#section-team").screenshot({ path: CAPT + "/21-pense-bete.png" });
    await page.click(".note-perso:has-text('Turquoise') .note-fait");
    notes = (await appels(page, "ecrire_donnees")).filter((a) => a.nom === "notes");
    const derniere = notes[notes.length - 1].valeur;
    verifier(!derniere.cra && derniere.eni.texte === "Vendre les ressources", "✓ efface la note de Cra, celle d'Eni reste");
    // Temps de jeu (onglet Journée)
    await onglet(page, "equipe");
    await page.waitForTimeout(60);
    const lignes = await page.$$eval(".temps-ligne", (e) => e.map((x) => x.textContent));
    verifier(lignes.length === 3 && lignes[0].startsWith("Cra") && lignes[0].includes("1 h 15 joué") && lignes[0].includes("2 h connecté"), "aujourd'hui : Cra 1 h 15 joué / 2 h connecté, en tête");
    verifier(lignes[2].startsWith("Enu") && lignes[2].includes("0 min joué"), "Enu connecté mais pas joué");
    verifier((await page.textContent("#temps-resume")).includes("1 h 45 aujourd'hui") && (await page.textContent("#temps-resume")).includes("session 47 min"), "résumé : 1 h 45 aujourd'hui + session en cours");
    await page.locator("#section-temps").screenshot({ path: CAPT + "/21-temps-jour.png" });
    await page.click(".temps-vue[data-vue='semaine']");
    verifier((await page.$$(".temps-col")).length === 7, "vue 7 jours : 7 colonnes");
    verifier((await page.$$eval(".temps-ligne", (e) => e[0].textContent)).includes("4 h 05 joué"), "7 jours : Cra 4 h 05 au total");
    await page.locator("#section-temps").screenshot({ path: CAPT + "/21-temps-semaine.png" });
    await page.selectOption("#rappel-pause", "120");
    verifier((await derniersReglages()).pauseMin === 120, "rappel de pause après 2 h enregistré");
    await page.evaluate(() => window.__declencher("rappel-pause", "Ça fait 2 heures que tu joues sans pause."));
    await page.waitForTimeout(60);
    verifier(await page.evaluate(() => window.__naturelles.some((n) => n.texte.startsWith("Ça fait 2 heures"))), "rappel de pause dit à voix haute");
    // Anti-veille (onglet Réglages)
    await onglet(page, "reglages");
    verifier(!(await page.isChecked("#anti-veille")) && await page.isDisabled("#anti-veille-ecran"), "anti-veille coupé par défaut, case écran grisée");
    await page.check("#anti-veille");
    await page.waitForTimeout(80);
    const r = await derniersReglages();
    verifier(r.antiVeille === true && r.ecran === false && r.garde === false && r.pauseMin === 120, "anti-veille activé sans toucher aux autres réglages");
    verifier((await page.textContent("#anti-veille-etat")).includes("éveillé") && await page.isEnabled("#anti-veille-ecran"), "état « PC gardé éveillé » affiché");
    await page.locator("#section-veille").screenshot({ path: CAPT + "/21-anti-veille.png" });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // Temps de jeu vide : message d'accueil.
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 700 });
    await page.evaluate(() => { window.__tempsVide = true; });
    await page.evaluate(() => window.__surveillance.charger());
    await onglet(page, "equipe");
    await page.waitForTimeout(60);
    verifier((await page.textContent("#temps-jeu")).includes("le compteur tourne tout seul"), "pas encore de temps : message d'accueil");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Recherche rapide (Ctrl+Espace) ----------
  console.log("Recherche rapide");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "recherche.html", { width: 560, height: 420 });
    const copie = () => page.evaluate(() => window.__copie || null);
    const fermetures = async () => (await appels(page, "fermer_recherche")).length;
    verifier(await page.evaluate(() => document.activeElement && document.activeElement.id === "texte"), "le champ a le focus à l'ouverture");
    verifier((await page.textContent("#vide")).includes("-2,-3"), "aide affichée quand il n'y a rien");
    await page.screenshot({ path: CAPT + "/18-recherche-vide.png" });
    // Recherche : le local (Dofus) d'abord, puis DofusDB.
    await page.fill("#texte", "bouftou");
    await page.waitForTimeout(450);
    let noms = await page.$$eval(".res .nom", (l) => l.map((e) => e.textContent));
    verifier(noms[0] === "Bouftou" && noms.includes("Donjon des Bouftous"), "résultats DofusDB affichés (monstres, donjon, PNJ)");
    verifier((await page.textContent("#liste")).includes("DofusDB"), "groupe « DofusDB »");
    verifier(await page.isVisible(".res.sel"), "le premier résultat est sélectionné");
    verifier((await appels(page, "ajuster_recherche")).length > 0, "la fenêtre prend la hauteur du contenu");
    await page.screenshot({ path: CAPT + "/18-recherche-bouftou.png" });
    // Flèche bas jusqu'au donjon puis Entrée : /travel de l'entrée.
    const iDonjon = noms.indexOf("Donjon des Bouftous");
    for (let i = 0; i < iDonjon; i++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    verifier((await copie()) === "/travel 5,7", "Entrée sur un donjon copie /travel 5,7");
    // Monstre dans 2 zones : Entrée ouvre le choix de la zone, Échap revient.
    await page.fill("#texte", "bouftou");
    await page.waitForTimeout(450);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    verifier((await page.textContent("#liste")).includes("Où trouver : Bouftou"), "monstre à plusieurs zones : choix de la zone");
    await page.screenshot({ path: CAPT + "/18-recherche-zones.png" });
    await page.keyboard.press("Escape");
    verifier((await fermetures()) === 0 && (await page.textContent("#liste")).includes("DofusDB"), "Échap revient aux résultats sans fermer");
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    verifier((await copie()) === "/travel 3,-18", "zone choisie : carte centrale copiée (/travel 3,-18)");
    // Clic sur un Dofus local à donjon.
    await page.fill("#texte", "kaliptus");
    await page.waitForTimeout(450);
    verifier((await page.textContent("#liste")).includes("Dans Kompagnon"), "Dofus trouvé dans la base locale");
    await page.click(".res:has-text('Dofus Kaliptus')");
    await page.waitForTimeout(150);
    verifier((await copie()) === "/travel -5,14", "clic sur un Dofus à donjon : /travel de l'entrée");
    // Coordonnées tapées : pas d'appel DofusDB.
    const avantDb = (await appels(page, "recherche_dofusdb")).length;
    await page.fill("#texte", "-2, -3");
    await page.waitForTimeout(400);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    verifier((await copie()) === "/travel -2,-3", "coordonnées tapées → /travel -2,-3");
    verifier((await appels(page, "recherche_dofusdb")).length === avantDb, "pas d'appel DofusDB pour des coordonnées");
    // PNJ sans position : message clair, rien de copié.
    await page.evaluate(() => (window.__copie = null));
    await page.fill("#texte", "bob le");
    await page.waitForTimeout(450);
    await page.keyboard.press("Enter");
    verifier((await copie()) === null && (await page.textContent("#message")).includes("Position inconnue"), "PNJ sans position : message, rien copié");
    // Panne réseau : message d'erreur.
    await page.evaluate(() => (window.__rechercheHorsLigne = true));
    await page.fill("#texte", "tofu des bois");
    await page.waitForTimeout(450);
    verifier((await page.textContent("#vide")).includes("Impossible de joindre DofusDB"), "sans Internet : message clair");
    await page.evaluate(() => (window.__rechercheHorsLigne = false));
    // Réouverture : champ vidé, récents affichés.
    await page.evaluate(() => window.__declencher("recherche-ouverte", null));
    await page.waitForTimeout(100);
    verifier((await page.inputValue("#texte")) === "", "réouverture : champ vidé");
    const recents = await page.textContent("#liste");
    verifier(recents.includes("Récents") && recents.includes("Carte [-2,-3]") && recents.includes("Dofus Kaliptus"), "les dernières recherches sont proposées");
    await page.screenshot({ path: CAPT + "/18-recherche-recents.png" });
    await page.keyboard.press("Escape");
    verifier((await fermetures()) === 1, "Échap ferme la barre");
    // Recherche universelle (0.56.6) : quêtes, objets, portails notés.
    await page.fill("#texte", "tofu perdu");
    await page.waitForTimeout(450);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    const ouverte = await page.evaluate(() => JSON.parse(localStorage.getItem("guide-ouvrir-quete") || "null"));
    verifier(ouverte && ouverte.id === 101 && (await appels(page, "afficher_guide")).some((a) => a.visible === true) && (await fermetures()) === 2, "quête trouvée → ouverte dans le guide, barre fermée");
    await page.fill("#texte", "gelano");
    await page.waitForTimeout(450);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    verifier((await copie()) === "Gelano", "objet trouvé → nom copié (hôtel de vente)");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // Fenêtre principale : réglage du raccourci de recherche.
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 });
    await onglet(page, "carte");
    await page.waitForTimeout(500);
    verifier((await page.inputValue("#r-recherche")) === "Ctrl + Espace", "raccourci de recherche affiché « Ctrl + Espace »");
    await page.click("#ouvrir-recherche");
    await page.waitForTimeout(50);
    verifier((await appels(page, "ouvrir_recherche")).length === 1, "bouton « essayer » ouvre la recherche");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Guide ↔ carte : le 🎯 suit les coches, une couleur par quête ----------
  console.log("Guide ↔ carte : 🎯 qui avance, couleurs par quête");
  {
    const progressionDepart = {
      Cra: { quete: { id: 101, nom: "L'éveil du Tofu" }, etape: 0, faits: [], historique: [] },
      Eni: { quete: { id: 102, nom: "Le Tofu perdu" }, etape: 0, faits: [], historique: [] },
    };
    const contexte = await navigateur.newContext({ viewport: { width: 400, height: 640 }, locale: "fr-FR" });
    const erreurs = [];
    const nouvellePage = async (fichier, init) => {
      const p = await contexte.newPage();
      p.on("pageerror", (e) => erreurs.push(fichier + " pageerror: " + e.message));
      if (init) await p.addInitScript({ content: init });
      await p.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus, evenements })});` });
      await p.goto("file://" + path.join(UI, fichier));
      await p.waitForTimeout(700);
      return p;
    };
    const guide = await nouvellePage("guide.html", "window.__progressionDepart = " + JSON.stringify(progressionDepart) + ";");
    const lire = (p, cle) => p.evaluate((c) => JSON.parse(localStorage.getItem(c) || "null"), cle);
    let obj = await lire(guide, "carte-objectif");
    verifier(obj && obj.id === 11 && obj.x === 3 && obj.y === -5 && obj.etape === 1 && obj.etapes === 2 && obj.quete_id === 101, "🎯 = 1er objectif avec position, étape 1/2 → " + JSON.stringify(obj));
    let team = await lire(guide, "carte-objectifs-team");
    verifier(team && team.length === 1 && team[0].perso === "Eni" && team[0].quete === "Le Tofu perdu", "🚩 de l'autre perso de la team publié → " + JSON.stringify(team));
    verifier(obj.couleur && team[0].couleur && obj.couleur !== team[0].couleur, "chaque quête a sa couleur (" + obj.couleur + " / " + (team && team[0].couleur) + ")");
    // Réponses des dialogues (0.60) : la bonne réplique d'après Dofus pour les Noobs, sous l'objectif.
    await guide.waitForSelector(".repliques li", { timeout: 3000 }).catch(() => {});
    const reps = await guide.$$eval(".repliques li", (l) => l.map((e) => e.textContent));
    verifier(reps.join("|") === "Je cherche mon Tofu|Il est parti par là", "« Aller voir Bob » : répliques à choisir affichées, numérotées → " + reps.join(" | "));
    const appelR = await guide.evaluate(() => (window.__appelsRepliques || [])[0]);
    verifier(appelR && appelR.pnj === "Bob le PNJ" && appelR.urls[0].startsWith("https://www.dofuspourlesnoobs.com/"), "PNJ tiré de l'objectif et page DPLN de la quête demandée → " + JSON.stringify(appelR));
    verifier((await guide.textContent(".repliques-source")).includes("Dofus pour les Noobs"), "source citée sous les répliques");
    await guide.screenshot({ path: CAPT + "/41-guide-repliques.png" });
    // On peut toujours noter la sienne : affichée en vert pour tous les persos.
    await guide.click(".repliques-source button");
    await guide.fill(".reponse input", "Je cherche mon Tofu");
    await guide.press(".reponse input", "Enter");
    await guide.waitForSelector(".rep-texte", { timeout: 3000 }).catch(() => {});
    verifier((await guide.textContent(".rep-texte").catch(() => "")) === "Je cherche mon Tofu" && Object.values(await lire(guide, "quete-reponses")).includes("Je cherche mon Tofu"), "réponse notée → affichée en vert et gardée (quete-reponses)");
    // Touche « objectif fait » (sans quitter le jeu) : le 🎯 est coché et passe au suivant.
    await guide.evaluate(() => window.__declencher("objectif-fait-touche", null));
    await guide.waitForTimeout(300);
    verifier(await guide.isChecked(".objectif:has-text('Aller voir Bob') input"), "touche « objectif fait » → l'objectif 🎯 est coché dans le guide");
    obj = await lire(guide, "carte-objectif");
    verifier(obj && obj.id === 13 && obj.x === -1 && obj.y === 4, "coché → le 🎯 passe à l'objectif suivant avec position → " + JSON.stringify(obj));
    // La carte (autre fenêtre) affiche les deux quêtes avec leur couleur et le ✓.
    const carte = await nouvellePage("carte.html");
    const suivi = await carte.textContent(".km-suivi");
    verifier(suivi.includes("Récupérer 2 paquetages") && suivi.includes("Eni") && suivi.includes("1/2"), "carte : 🎯 + 🚩 Eni + étape 1/2 → " + suivi.replace(/\s+/g, " "));
    const couls = await carte.evaluate(() => [...document.querySelectorAll(".km-obj-ligne")].map((l) => l.style.getPropertyValue("--qc")));
    verifier(couls.length === 2 && couls[0] === obj.couleur && couls[0] !== couls[1], "carte : une couleur par ligne de quête → " + JSON.stringify(couls));
    await carte.screenshot({ path: CAPT + "/23-carte-quetes-couleurs.png" });
    // Tournée de la team : ordre conseillé depuis ta position, « prochain arrêt ».
    await carte.evaluate(() => window.__declencher("position-joueur", { x: 3, y: -4, source: "ecran", perso: "Cra", date: 1 }));
    await carte.waitForTimeout(150);
    await carte.click(".km-tournee");
    await carte.waitForTimeout(150);
    const prochain = await carte.textContent(".km-prochain");
    verifier(prochain.includes("1.") && prochain.includes("Eni") && prochain.includes("[3,-5]") && prochain.includes("1 carte"), "tournée : depuis [3,-4], prochain arrêt = 🚩 Eni [3,-5] (le plus proche) → " + prochain.replace(/\s+/g, " "));
    await carte.screenshot({ path: CAPT + "/23-carte-tournee.png" });
    await carte.evaluate(() => window.__declencher("position-joueur", { x: 3, y: -5, source: "ecran", perso: "Cra", date: 2 }));
    await carte.waitForTimeout(150);
    verifier((await carte.textContent(".km-prochain")).includes("Récupérer 2 paquetages"), "arrivé chez Eni → prochain arrêt = le 🎯 de Cra");
    verifier((await carte.textContent(".km-toast")).includes("Arrêt Eni"), "toast « 🧭 Arrêt Eni … ensuite … »");
    await carte.click(".km-prochain");
    await carte.waitForTimeout(100);
    verifier((await appels(carte, "copier")).some((c) => c.texte === "/travel -1,4"), "▶ prochain arrêt → /travel -1,4 copié");
    await carte.click(".km-tournee");
    // ✓ sur la carte : le guide coche, le 🎯 avance (objectif 12 sans position, donc 13 reste… on coche 13).
    await carte.click(".km-obj-ligne:not(.km-obj-team) .km-obj-fait");
    await carte.waitForTimeout(400);
    verifier((await guide.isChecked(".objectif:has-text('Récupérer 2 paquetages') input")), "✓ sur la carte → l'objectif est coché dans le guide");
    obj = await lire(guide, "carte-objectif");
    verifier(obj === null, "objectif restant sans position (Vaincre 3 Tofu) : plus de 🎯 en attendant → " + JSON.stringify(obj));
    // Dernière coche de l'étape : le guide passe tout seul à l'étape 2.
    await guide.click(".objectif:has-text('Vaincre') input");
    await guide.waitForTimeout(200);
    verifier((await guide.textContent("#contenu")).includes("On passe à la suivante"), "étape finie : « On passe à la suivante… »");
    await guide.screenshot({ path: CAPT + "/23-guide-avance.png" });
    await guide.waitForTimeout(1300);
    verifier((await guide.textContent("#contenu")).includes("Étape 2 / 2"), "étape finie → le guide passe tout seul à l'étape 2");
    // Revenir en arrière ne relance pas l'avance auto.
    await guide.click("#pied button:has-text('Précédente')");
    await guide.waitForTimeout(1500);
    verifier((await guide.textContent("#contenu")).includes("Étape 1 / 2"), "◂ Précédente sur une étape finie : on y reste (pas d'avance auto)");
    // ✓ du 🚩 d'Eni sur la carte : la progression d'Eni avance (quête d'une seule étape → terminée, plus de 🚩).
    await carte.click(".km-obj-team .km-obj-fait");
    await carte.waitForTimeout(400);
    team = await lire(carte, "carte-objectifs-team");
    verifier(team && team[0].id === 13, "✓ du 🚩 Eni → son objectif suivant → " + JSON.stringify(team));
    // Pastille : la quête change de couleur, partout.
    const avant = team[0].couleur;
    await carte.click(".km-obj-team .km-obj-pastille");
    await carte.waitForTimeout(400);
    team = await lire(carte, "carte-objectifs-team");
    verifier(team && team[0].couleur !== avant, "clic sur la pastille → nouvelle couleur pour la quête d'Eni (" + avant + " → " + (team && team[0].couleur) + ")");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Mini-map ----------
  console.log("Mini-map");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "carte.html", { width: 380, height: 460 });
    await page.waitForTimeout(300);
    const etat = () => page.evaluate(() => document.getElementById("carte").__carte.etat());
    const copie = () => page.evaluate(() => window.__copie || null);
    const cliquerCase = async (x, y, bouton = "left") => {
      const [px, py] = await page.evaluate(([x, y]) => document.getElementById("carte").__carte.versEcran(x, y), [x, y]);
      const r = await page.locator("canvas").boundingBox();
      await page.mouse.click(r.x + px, r.y + py, { button: bouton });
      await page.waitForTimeout(60);
    };
    verifier((await etat()).fond, "fond de carte chargé");
    verifier(await page.isHidden(".km-etat"), "pas de message d'état une fois le fond chargé");
    verifier((await appels(page, "carte_fond")).length === 1, "fond demandé une seule fois");
    await page.screenshot({ path: CAPT + "/21-carte-monde.png" });
    // Monstre → ses zones s'allument.
    await page.fill(".km-texte", "bouftou");
    await page.waitForTimeout(450);
    const res = await page.textContent(".km-resultats");
    verifier(res.includes("Bouftou") && res.includes("Donjon des Bouftous"), "résultats DofusDB proposés");
    verifier((await page.locator(".km-res").first().textContent()).includes("Bouftou") && (await page.locator(".km-res .km-ico").first().textContent()) === "🐗", "monstres en premier");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "carte_zones"))[0]) === JSON.stringify({ ids: [10, 11] }), "cartes des 2 zones demandées");
    verifier((await page.locator(".km-puce").count()) === 2, "2 zones affichées en puces");
    verifier((await page.textContent(".km-zones")).includes("Plaine des Bouftous 0/4"), "compteur de cases visitées 0/4");
    const cam = (await etat()).camera;
    verifier(cam.cx > 0 && cam.cx < 5 && cam.cy > -22 && cam.cy < -17, "carte recadrée tout de suite sur les zones");
    verifier(await page.evaluate(() => JSON.parse(localStorage.getItem("carte-selection")).zones.length) === 2, "recherche gardée (localStorage)");
    await page.screenshot({ path: CAPT + "/21-carte-bouftou.png" });
    // Clic sur une case : /travel copié et case cochée.
    await cliquerCase(1, -20);
    verifier((await copie()) === "/travel 1,-20", "clic sur une case : /travel 1,-20 copié");
    verifier((await etat()).visitees.includes("1,-20"), "case cochée « déjà visitée »");
    verifier((await page.textContent(".km-zones")).includes("Plaine des Bouftous 1/4"), "compteur 1/4");
    verifier((await page.textContent(".km-toast")).includes("/travel 1,-20"), "message de confirmation");
    await cliquerCase(2, -20);
    // Survol : nom de la zone et coche.
    const [hx, hy] = await page.evaluate(() => document.getElementById("carte").__carte.versEcran(1, -20));
    const boite = await page.locator("canvas").boundingBox();
    await page.mouse.move(boite.x + hx, boite.y + hy);
    await page.waitForTimeout(60);
    const bulle = await page.textContent(".km-bulle");
    verifier(bulle.includes("[1,-20]") && bulle.includes("Plaine des Bouftous · Astrub") && bulle.includes("déjà visitée"), "bulle : coordonnées, zone, région, visitée");
    await page.screenshot({ path: CAPT + "/21-carte-visitees.png" });
    // Clic droit : décocher.
    await cliquerCase(1, -20, "right");
    verifier(!(await etat()).visitees.includes("1,-20") && (await etat()).visitees.includes("2,-20"), "clic droit : case décochée");
    // Puce de zone : recadre et copie la carte centrale.
    await page.click(".km-puce:has-text('Champs')");
    await page.waitForTimeout(60);
    verifier((await copie()) === "/travel 3,-18", "puce de zone : /travel de la carte centrale");
    // Glisser ne copie rien.
    await page.evaluate(() => (window.__copie = null));
    await page.mouse.move(boite.x + 100, boite.y + 100);
    await page.mouse.down();
    await page.mouse.move(boite.x + 160, boite.y + 130, { steps: 5 });
    await page.mouse.up();
    verifier((await copie()) === null, "glisser déplace la carte sans rien copier");
    const avant = (await etat()).camera.s;
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(50);
    verifier((await etat()).camera.s < avant, "molette : zoom");
    // Coordonnées tapées.
    await page.fill(".km-texte", "-2,-3");
    await page.waitForTimeout(400);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(100);
    verifier((await copie()) === "/travel -2,-3", "coordonnées tapées → /travel -2,-3");
    verifier((await etat()).selection.points[0].x === -2, "marqueur posé sur [-2,-3]");
    // Synchro avec l'onglet Outils de la fenêtre principale (même localStorage).
    const principale = await contexte.newPage();
    principale.on("pageerror", (e) => erreurs.push("pageerror (principale): " + e.message));
    await page.addInitScript({ content: "if (!localStorage.getItem('rubriques-ouvertes')) localStorage.setItem('rubriques-ouvertes', '\"*\"');" });
    await principale.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus })});` });
    await principale.addInitScript(() => localStorage.setItem("onglet-principal", "equipe"));
    await principale.goto("file://" + path.join(UI, "index.html"));
    await principale.waitForTimeout(500);
    verifier((await appels(principale, "carte_fond")).length === 0, "fenêtre principale : fond pas chargé tant que l'onglet Carte est fermé");
    await onglet(principale, "carte");
    await principale.waitForFunction(() => (document.querySelector("#carte-principale .km-zones") || {}).textContent?.includes("-2,-3"), null, { timeout: 10000 }).catch(() => {});
    verifier(await principale.isVisible("#carte-principale canvas"), "mini-map visible dans l'onglet Carte");
    verifier((await principale.textContent("#carte-principale .km-zones")).includes("-2,-3"), "onglet Carte : reprend la dernière recherche");
    await page.evaluate(() => localStorage.setItem("carte-dernier-travel", JSON.stringify({ x: -7, y: 10, nom: "test" })));
    await principale.waitForFunction(() => { const c = document.getElementById("carte-principale").__carte.etat().camera; return c.cx === -7 && c.cy === 10; }, null, { timeout: 10000 }).catch(() => {});
    const camP = await principale.evaluate(() => document.getElementById("carte-principale").__carte.etat().camera);
    verifier(camP.cx === -7 && camP.cy === 10, "/travel copié ailleurs : la carte s'y place tout de suite");
    await principale.setViewportSize({ width: 800, height: 740 });
    await principale.evaluate(() => document.getElementById("section-carte").scrollIntoView());
    await principale.waitForTimeout(150);
    await principale.screenshot({ path: CAPT + "/21-carte-onglet-outils.png" });
    await principale.click("#carte-visible");
    await principale.waitForTimeout(50);
    verifier((await appels(principale, "afficher_carte")).some((a) => a.visible === true), "case « Mini-map » ouvre la fenêtre flottante");
    // Remise à zéro (partagée).
    await page.click(".km-reset");
    await page.waitForTimeout(80);
    const e0 = await etat();
    verifier(e0.selection === null && e0.visitees.length === 0 && (await page.locator(".km-puce").count()) === 0, "↺ efface marqueurs et cases cochées");
    await principale.waitForTimeout(80);
    verifier((await principale.evaluate(() => document.getElementById("carte-principale").__carte.etat().visitees.length)) === 0, "remise à zéro reprise dans l'onglet Outils");
    await page.click("#fermer");
    await page.waitForTimeout(30);
    verifier((await appels(page, "afficher_carte")).some((a) => a.visible === false), "✕ cache la mini-map");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }
  // Mini-map v2 : vraies tuiles, position auto, suivi de quête.
  console.log("Mini-map v2 (tuiles, position, quête)");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "carte.html", { width: 420, height: 520 });
    await page.waitForTimeout(500);
    const etat = () => page.evaluate(() => document.getElementById("carte").__carte.etat());
    const tuiles = await appels(page, "carte_tuile");
    verifier(tuiles.length > 0 && tuiles.every((t) => t.numero >= 1 && t.numero <= 1560), "tuiles de la vraie carte demandées (" + tuiles.length + ")");
    verifier(tuiles.some((t) => t.echelle === "0.2"), "carte entière en petit chargée d'abord (échelle 0.2)");
    // Une case est plus large que haute, comme dans le jeu (69,5 × 49,7).
    const [ax, ay] = await page.evaluate(() => document.getElementById("carte").__carte.versEcran(0, 0));
    const [bx, by] = await page.evaluate(() => document.getElementById("carte").__carte.versEcran(1, 1));
    verifier(Math.abs((by - ay) / (bx - ax) - 49.7 / 69.5) < 0.01, "proportions des cartes du jeu respectées");
    // Position reçue (lue à l'écran) : point bleu, la carte suit.
    await page.evaluate(() => window.__TAURI__.event.emit("position-joueur", { x: 5, y: -18, source: "ecran", perso: "Cra", date: 1 }));
    await page.waitForTimeout(150);
    let e = await etat();
    verifier(e.joueur && e.joueur.x === 5 && e.camera.cx === 5 && e.camera.cy === -18, "position lue : la carte se centre sur toi");
    verifier((await page.textContent(".km-ou")).includes("Cra : [5,-18]") && (await page.textContent(".km-ou")).includes("lue à l'écran"), "bandeau « où je suis » avec la source");
    const fines = await appels(page, "carte_tuile");
    verifier(fines.some((t) => t.echelle !== "0.2"), "zoom : tuiles plus fines demandées");
    // Suivi de quête : le guide publie l'objectif.
    await page.evaluate(() => localStorage.setItem("carte-objectif", JSON.stringify({ x: 3, y: -21, texte: "Aller voir Bob le PNJ", quete: "L'éveil du Tofu", perso: "Cra" })));
    const autre = await contexte.newPage();
    await page.addInitScript({ content: "if (!localStorage.getItem('rubriques-ouvertes')) localStorage.setItem('rubriques-ouvertes', '\"*\"');" });
    await autre.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus })});` });
    await autre.goto("file://" + path.join(UI, "carte.html"));
    await autre.waitForTimeout(400);
    verifier((await autre.textContent(".km-suivi")).includes("L'éveil du Tofu") && (await autre.textContent(".km-suivi")).includes("[3,-21]"), "objectif de quête affiché dans la carte");
    await autre.evaluate(() => localStorage.setItem("carte-objectif", JSON.stringify({ x: 4, y: -21, texte: "Aller voir Bob le PNJ", quete: "L'éveil du Tofu", perso: "Cra" })));
    await page.waitForTimeout(150);
    e = await etat();
    verifier(e.objectif && e.objectif.x === 4, "objectif changé dans le guide : la carte suit");
    await page.waitForTimeout(150);
    verifier((await page.textContent(".km-suivi")).includes("4 cartes"), "distance jusqu'à l'objectif (4 cartes)");
    await page.screenshot({ path: CAPT + "/22-carte-tuiles-quete.png" });
    await page.click(".km-obj");
    await page.waitForTimeout(80);
    verifier((await page.evaluate(() => window.__copie)) === "/travel 4,-21", "clic sur l'objectif : /travel copié");
    // Arrivée sur l'objectif.
    await page.evaluate(() => window.__TAURI__.event.emit("position-joueur", { x: 4, y: -21, source: "ecran", perso: "Cra", date: 2 }));
    await page.waitForTimeout(100);
    verifier((await page.textContent(".km-toast")).includes("objectif"), "message à l'arrivée sur l'objectif");
    verifier((await page.textContent(".km-suivi")).includes("tu y es"), "« tu y es » dans le suivi");
    // Chasse au trésor : la carte se place sur le départ et la carte candidate.
    await autre.evaluate(() => localStorage.setItem("carte-chasse", JSON.stringify({ depart: [-25, -36], candidats: [[-23, -36], [-20, -36]], nom: "Théière" })));
    await page.waitForTimeout(200);
    e = await etat();
    verifier(Math.abs(e.camera.cx + 24) <= 1.5 && Math.abs(e.camera.cy + 36) <= 1.5, "chasse : la carte montre le départ et la carte candidate → " + e.camera.cx + "," + e.camera.cy);
    await page.screenshot({ path: CAPT + "/22b-carte-chasse.png" });
    await autre.evaluate(() => localStorage.removeItem("carte-chasse"));
    // Marqueurs partagés (0.59) : Maj + clic envoie la case à l'équipe ; ceux des autres sont dessinés.
    await autre.evaluate(() => localStorage.setItem("carte-marqueurs-equipe", JSON.stringify([{ x: -24, y: -36, nom: "Lou", texte: "Archi ici", temps: Date.now() / 1000 }])));
    await page.waitForTimeout(150);
    const [mkx, mky] = await page.evaluate(() => { const c = document.querySelector(".km-vue canvas"); const r = c.getBoundingClientRect(); const [x, y] = document.getElementById("carte").__carte.versEcran(-24, -36); return [r.left + x, r.top + y]; });
    await page.mouse.move(mkx, mky);
    await page.waitForTimeout(100);
    verifier((await page.textContent(".km-bulle")).includes("📌 Lou : Archi ici"), "marqueur de l'équipe : nom et texte dans la bulle");
    await page.keyboard.down("Shift");
    await page.mouse.click(mkx, mky);
    await page.keyboard.up("Shift");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "equipe_message")).pop()) === JSON.stringify({ genre: "marque", x: -24, y: -36, texte: "" }), "Maj + clic : case montrée à l'équipe");
    await autre.evaluate(() => localStorage.removeItem("carte-marqueurs-equipe"));
    // Donjon repéré : bannière avec « Ouvrir la fiche ».
    await page.evaluate(() => window.__declencher("donjon-detecte", { id: 7, nom: "Pinacle du Temple", suggere: true }));
    await page.waitForTimeout(80);
    verifier(await page.isVisible(".km-donjon") && (await page.textContent(".km-donjon")).includes("Pinacle du Temple"), "carte : bannière « Donjon repéré »");
    await page.click(".km-donjon-ouvrir");
    await page.waitForTimeout(80);
    verifier(JSON.stringify(await appels(page, "donjon_ouvrir_fiche")) === JSON.stringify([{ id: 7 }]) && !(await page.isVisible(".km-donjon")), "bannière : la fiche s'ouvre sur un clic, la bannière se ferme");
    // Objectif dans un autre monde : pas de distance, le nom du monde à la place, /travel quand même copié.
    await autre.evaluate(() => localStorage.setItem("carte-objectif", JSON.stringify({ x: 21, y: 64, monde: 42, texte: "Entrer dans le Pinacle", quete: "Open Source", perso: "Cra" })));
    await page.waitForTimeout(200);
    verifier((await page.textContent(".km-suivi")).includes("🌐") && !(await page.textContent(".km-suivi")).includes("tu y es"), "objectif dans un autre monde : monde affiché au lieu de la distance");
    await page.click(".km-obj");
    await page.waitForTimeout(80);
    verifier((await page.evaluate(() => window.__copie)) === "/travel 21,64", "objectif d'un autre monde : /travel copié");
    await autre.evaluate(() => localStorage.setItem("carte-objectif", JSON.stringify({ x: 4, y: -21, texte: "Aller voir Bob le PNJ", quete: "L'éveil du Tofu", perso: "Cra" })));
    await page.waitForTimeout(200);
    // 📍 Je suis ici.
    await page.click(".km-ici");
    const [px, py] = await page.evaluate(() => document.getElementById("carte").__carte.versEcran(2, -19));
    const r = await page.locator("canvas").boundingBox();
    await page.evaluate(() => (window.__copie = null));
    await page.mouse.click(r.x + px, r.y + py);
    await page.waitForTimeout(100);
    e = await etat();
    verifier(JSON.stringify(await appels(page, "position_definir")) === JSON.stringify([{ x: 2, y: -19 }]), "📍 puis clic : position donnée à la main");
    verifier(e.joueur.x === 2 && e.joueur.source === "manuel" && !e.placer, "position manuelle affichée, mode 📍 terminé");
    verifier((await page.evaluate(() => window.__copie)) === null, "📍 : rien de copié");
    // Glisser arrête le suivi ; ◎ le remet.
    await page.mouse.move(r.x + 150, r.y + 150);
    await page.mouse.down();
    await page.mouse.move(r.x + 220, r.y + 190, { steps: 5 });
    await page.mouse.up();
    verifier(!(await etat()).suivre, "glisser la carte arrête de suivre la position");
    await page.click(".km-suivre");
    await page.waitForTimeout(50);
    e = await etat();
    verifier(e.suivre && e.camera.cx === 2, "◎ : la carte revient sur toi");
    // Calque schématique.
    await page.click(".km-calque");
    verifier(!(await etat()).modeTuiles, "▦ : carte schématique");
    await page.click(".km-calque");
    // Réglages : case et test.
    await page.click(".km-reglages summary");
    verifier(await page.isChecked(".km-auto"), "position auto cochée par défaut");
    await page.uncheck(".km-auto");
    await page.waitForTimeout(30);
    verifier(JSON.stringify((await appels(page, "reglage_position_auto")).pop()) === JSON.stringify({ active: false }), "décocher coupe la lecture de l'écran");
    await page.click(".km-test");
    await page.waitForTimeout(4600);
    verifier((await page.textContent(".km-test-res")).includes("Lu : [5,-18]"), "« Tester maintenant » montre ce qui est lu");
    verifier((await page.textContent(".km-test-res")).includes("Zone : Astrub (Monde des Douze)"), "« Tester maintenant » montre la zone reconnue et son monde");
    await page.screenshot({ path: CAPT + "/22-carte-reglages.png" });
    // Mondes (0.55 de la feuille de route) : Incarnam, dimensions, La Source.
    await page.click(".km-reglages summary");
    const optionsMonde = await page.$$eval(".km-monde option", (l) => l.map((o) => o.textContent));
    verifier(optionsMonde[0].includes("Auto") && optionsMonde.includes("Incarnam") && optionsMonde.includes("La Source"), "sélecteur de monde : Auto + mondes de DofusDB (" + optionsMonde.length + ")");
    await page.evaluate(() => window.__TAURI__.event.emit("position-joueur", { x: 2, y: -3, monde: 2, monde_nom: "Incarnam", zone: "Incarnam", confiance: 100, fiable: true, source: "ecran", perso: "Cra", date: 3 }));
    await page.waitForTimeout(400);
    let em = await etat();
    verifier(em.monde === 2 && em.joueur.x === 2, "zone « Incarnam » lue : la carte passe toute seule sur Incarnam");
    verifier((await page.textContent(".km-ou")).includes("Incarnam · [2,-3]"), "bandeau : monde + coordonnées");
    const tuilesInc = (await appels(page, "carte_tuile")).filter((t) => t.monde === 2);
    verifier(tuilesInc.length > 0 && tuilesInc.every((t) => ["0.25", "0.5", "0.75", "1"].includes(t.echelle)), "tuiles d'Incarnam demandées à ses propres échelles (" + tuilesInc.length + ")");
    const [ix0, iy0] = await page.evaluate(() => document.getElementById("carte").__carte.versEcran(0, 0));
    const [ix1, iy1] = await page.evaluate(() => document.getElementById("carte").__carte.versEcran(1, 1));
    verifier(Math.abs((iy1 - iy0) / (ix1 - ix0) - 260 / 380) < 0.01, "proportions des cases d'Incarnam (380 × 260)");
    await page.screenshot({ path: CAPT + "/25-carte-incarnam.png" });
    await page.evaluate(() => window.__TAURI__.event.emit("position-joueur", { x: 9, y: 30, monde: 2, monde_nom: "Incarnam", zone: "Incarnam", confiance: 60, fiable: false, source: "ecran", perso: "Cra", date: 4 }));
    await page.waitForTimeout(300);
    verifier((await page.textContent(".km-ou")).includes("Position incertaine") && await page.$eval(".km-ou", (e) => e.classList.contains("incertaine")), "score trop bas : « Position incertaine » en gris, pas de point trompeur");
    await page.screenshot({ path: CAPT + "/25-position-incertaine.png" });
    verifier(await page.evaluate(() => window.__etatPosition()) === "off", "lecture coupée plus haut : bouton « Position manuelle » gris");
    await page.evaluate(() => { const c = document.querySelector(".km-auto"); c.checked = true; c.dispatchEvent(new Event("change")); });
    await page.waitForFunction(() => window.__etatPosition() !== "off", null, { timeout: 3000 }).catch(() => {});
    verifier(await page.evaluate(() => window.__etatPosition()) === "doute", "bouton d'état visible : lecture douteuse (orange)");
    await page.evaluate(() => window.__TAURI__.event.emit("position-joueur", { x: 9, y: 30, monde: 2, monde_nom: "Incarnam", zone: "Incarnam", confiance: 100, fiable: true, source: "ecran", perso: "Cra", date: 5 }));
    // Machine lente (CI) : on attend le changement d'état plutôt qu'un délai fixe.
    await page.waitForFunction(() => window.__etatPosition() === "ok", null, { timeout: 3000 }).catch(() => {});
    verifier(await page.evaluate(() => window.__etatPosition()) === "ok" && (await page.textContent(".km-pos")).includes("Position auto"), "lecture fiable : bouton « Position auto » vert");
    await page.selectOption(".km-monde", "13");
    await page.waitForTimeout(200);
    verifier(JSON.stringify((await appels(page, "position_monde")).pop()) === JSON.stringify({ monde: 13 }) && (await etat()).monde === 13, "monde choisi à la main (Enutrosor) → position_monde(13), carte basculée");
    await page.selectOption(".km-monde", "0");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "position_monde")).pop()) === JSON.stringify({ monde: 0 }), "retour en automatique → position_monde(0)");
    await page.evaluate(() => window.__TAURI__.event.emit("position-joueur", { x: 5, y: -18, monde: 1, monde_nom: "Monde des Douze", zone: "Astrub", confiance: 100, fiable: true, source: "ecran", perso: "Cra", date: 5 }));
    await page.waitForTimeout(300);
    em = await etat();
    verifier(em.monde === 1 && (await page.textContent(".km-ou")).includes("[5,-18] Astrub"), "retour dans le Monde des Douze : zone lue affichée");
    // Couches (0.56.6) : zaaps par défaut, panneau à cocher, nom du repère dans la bulle.
    verifier((await appels(page, "carte_reperes")).length > 0, "couches : repères de DofusDB chargés (zaaps affichés par défaut)");
    await page.click(".km-couches-btn");
    verifier(await page.isVisible(".km-couches") && await page.isChecked(".km-couches [data-couche='zaap']") && !(await page.isChecked(".km-couches [data-couche='donjon']")), "◈ ouvre les couches : zaaps cochés, donjons non");
    await page.check(".km-couches [data-couche='donjon']");
    verifier(JSON.stringify(await page.evaluate(() => JSON.parse(localStorage.getItem("carte-couches")))) === JSON.stringify({ zaap: true, donjon: true }), "couche donjons gardée");
    await page.check(".km-couches [data-couche='passage']");
    await page.click(".km-couches-btn");
    const [zx, zy] = await page.evaluate(() => { const c = document.querySelector(".km-vue canvas"); const r = c.getBoundingClientRect(); const [x, y] = document.getElementById("carte").__carte.versEcran(5, -18); return [r.left + x, r.top + y]; });
    await page.mouse.move(zx, zy);
    await page.waitForTimeout(100);
    verifier((await page.textContent(".km-bulle")).includes("🌀 Zaap"), "survol de [5,-18] : « 🌀 Zaap » dans la bulle → " + await page.textContent(".km-bulle"));
    const [px6, py6] = await page.evaluate(() => { const c = document.querySelector(".km-vue canvas"); const r = c.getBoundingClientRect(); const [x, y] = document.getElementById("carte").__carte.versEcran(6, -18); return [r.left + x, r.top + y]; });
    await page.mouse.move(px6, py6);
    await page.waitForTimeout(100);
    verifier((await page.textContent(".km-bulle")).includes("🚪 Passage secret des Roublards"), "couche passages : accès caché dans la bulle");
    await page.click(".km-couches-btn");
    await page.uncheck(".km-couches [data-couche='passage']");
    await page.click(".km-couches-btn");
    // « Corriger » en 2 clics, calibration, journal.
    verifier(await page.isVisible(".km-corriger"), "« Corriger » proposé sous une position lue à l'écran");
    await page.selectOption(".km-corriger-monde", "2");
    await page.waitForTimeout(150);
    verifier(JSON.stringify((await appels(page, "position_corriger")).pop()) === JSON.stringify({ zone: "Astrub", monde: 2 }), "Corriger → position_corriger(zone lue, monde choisi)");
    await page.evaluate(() => { document.querySelector(".km-reglages").open = true; });
    await page.click(".km-corrections summary");
    await page.waitForFunction(() => document.querySelectorAll(".km-correction").length === 1, null, { timeout: 3000 }).catch(() => {});
    verifier((await page.textContent(".km-corrections-liste")).includes("« Astrub » → Incarnam"), "Mes corrections : la correction est listée");
    await page.click(".km-correction button");
    await page.waitForFunction(() => document.querySelector(".km-corrections-liste").textContent.includes("Aucune correction"), null, { timeout: 3000 }).catch(() => {});
    verifier(JSON.stringify((await appels(page, "position_oublier_correction")).pop()) === JSON.stringify({ zone: "Astrub" }) && (await page.textContent(".km-corrections-liste")).includes("Aucune correction"), "✕ oublier → position_oublier_correction, liste vide");
    // Signe de vie sans changement de case : le bouton reste vert, et la pause (Dofus pas devant) aussi.
    await page.evaluate(() => window.__TAURI__.event.emit("position-lecture", { fiable: false, monde: 1, x: 5, y: -18 }));
    await page.waitForFunction(() => window.__etatPosition() === "doute", null, { timeout: 3000 }).catch(() => {});
    verifier(await page.evaluate(() => window.__etatPosition()) === "doute", "signe de vie douteux → bouton orange");
    await page.evaluate(() => window.__TAURI__.event.emit("position-lecture", { fiable: true, monde: 1, x: 5, y: -18 }));
    await page.waitForFunction(() => window.__etatPosition() === "ok", null, { timeout: 3000 }).catch(() => {});
    await page.evaluate(() => window.__TAURI__.event.emit("position-lecture", { pause: true }));
    await page.waitForTimeout(100);
    verifier(await page.evaluate(() => window.__etatPosition()) === "ok", "signe de vie fiable puis pause : bouton toujours vert");
    // Sortie de dimension (0.59.7) : une lecture sûre dans un autre monde fait basculer la carte tout de suite.
    await page.evaluate(() => window.__TAURI__.event.emit("position-lecture", { fiable: true, monde: 13, x: 1, y: 1 }));
    await page.waitForTimeout(100);
    const mondeApres = await page.evaluate(() => document.querySelector(".km-carte").dataset.monde);
    await page.evaluate(() => window.__TAURI__.event.emit("position-lecture", { fiable: true, monde: 1, x: 5, y: -18 }));
    await page.waitForTimeout(100);
    const mondeRetour = await page.evaluate(() => document.querySelector(".km-carte").dataset.monde);
    verifier(mondeApres === "13" && mondeRetour === "1", "lecture sûre dans un autre monde → la mini-map bascule (13 puis retour au Douze) → " + mondeApres + "/" + mondeRetour);
    await page.evaluate(() => window.__TAURI__.event.emit("calibration-conseillee", { ecran: "2560x1440@144", premiere: false }));
    await page.waitForTimeout(100);
    verifier(await page.isVisible(".km-calibration") && (await page.textContent(".km-calibration")).includes("2560x1440@144"), "écran changé : bandeau « Calibrer » proposé");
    await page.click(".km-calibrer-vite");
    await page.waitForTimeout(3600);
    const resCalib = await page.textContent(".km-test-res");
    verifier(resCalib.includes("Calibré : zone 42 % × 26 %") && resCalib.includes("Astrub (Monde des Douze)") && !(await page.isVisible(".km-calibration")), "calibration : meilleure zone retenue, résultats des 4 essais");
    await page.click(".km-journal summary");
    await page.waitForTimeout(150);
    const lignesJ = await page.$$eval(".km-journal-ligne", (l) => l.map((e) => e.textContent));
    verifier(lignesJ.length === 2 && lignesJ[0].includes("rien de lisible") && lignesJ[1].includes("[5,-18]") && lignesJ[1].includes("100 %"), "journal : dernières lectures avec score");
    await page.click(".km-journal-copier");
    await page.waitForTimeout(150);
    const copieJ = await page.evaluate(() => window.__copie || "");
    verifier(copieJ.includes("2 lectures") && copieJ.includes("5,-18") && !copieJ.includes("Cra"), "journal copié sans nom de perso");
    await page.screenshot({ path: CAPT + "/25-calibration.png" });
    await autre.close();
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }
  // Chasse : 📍 recopie la position actuelle.
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "chasse.html", { width: 380, height: 560 });
    await page.addInitScript(() => { window.__position = { x: -25, y: -36, source: "ecran", perso: "Cra", date: 1 }; });
    await page.reload();
    await page.waitForTimeout(400);
    if (await page.isVisible("#dx")) {
      await page.click(".rangee button");
      await page.waitForTimeout(50);
      verifier((await page.inputValue("#dx")) === "-25" && (await page.inputValue("#dy")) === "-36", "chasse : 📍 met la position actuelle comme départ");
    } else verifier(false, "chasse : écran de départ visible");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }
  // Guide : l'objectif de l'étape devient le drapeau 🎯 de la carte.
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "guide.html", { width: 420, height: 640 });
    await page.waitForTimeout(500);
    const obj = await page.evaluate(() => JSON.parse(localStorage.getItem("carte-objectif") || "null"));
    verifier(!obj || (Number.isFinite(obj.x) && obj.quete !== undefined), "guide : objectif publié pour la carte (" + (obj ? obj.quete + " [" + obj.x + "," + obj.y + "]" : "aucune quête suivie") + ")");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }
  // Mini-map sans Internet : message clair, la recherche de zones reste possible.
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "carte.html", { width: 380, height: 460 });
    await page.addInitScript(() => { window.__carteHorsLigne = true; });
    await page.reload();
    await page.waitForTimeout(400);
    const t = await page.textContent(".km-etat");
    verifier(t.includes("Carte du monde indisponible") && t.includes("Réessayer"), "sans Internet : message + bouton Réessayer");
    await page.fill(".km-texte", "abrak");
    await page.waitForTimeout(400);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    verifier((await page.locator(".km-puce").count()) === 1, "zone trouvée même sans fond de carte");
    verifier((await page.textContent(".km-etat")).includes("indisponible"), "le message sur le fond reste affiché");
    await page.evaluate(() => (window.__carteHorsLigne = false));
    await page.click(".km-etat .km-btn");
    await page.waitForTimeout(150);
    verifier(await page.isHidden(".km-etat"), "Réessayer : fond chargé");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  await navigateur.close();
  console.log(`\n${reussis} vérifications réussies, ${echecs} en échec.`);
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
