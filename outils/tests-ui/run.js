// Tests de l'interface de Kompagnon dans Chrome, avec un faux cœur (stub.js).
let chromium;
try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const fs = require("fs");
const path = require("path");

const UI = path.join(__dirname, "..", "..", "ui");
const CAPT = path.join(__dirname, "captures");
fs.mkdirSync(CAPT, { recursive: true });
const dofus = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "src-tauri", "src", "dofus_connus.json"), "utf8")).dofus;
const stub = fs.readFileSync(path.join(__dirname, "stub.js"), "utf8");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";

let echecs = 0, reussis = 0;
function verifier(cond, texte) {
  if (cond) { reussis++; console.log("  ✓ " + texte); }
  else { echecs++; console.log("  ✗ " + texte); }
}

async function ouvrir(navigateur, page_, taille) {
  const contexte = await navigateur.newContext({ viewport: taille, locale: "fr-FR" });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") erreurs.push("console: " + m.text()); });
  await page.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus })});` });
  await page.goto("file://" + path.join(UI, page_));
  await page.waitForTimeout(400);
  return { page, erreurs, contexte };
}
const appels = (page, cmd) => page.evaluate((c) => window.__appels.filter((a) => a[0] === c).map((a) => a[1]), cmd);

(async () => {
  const navigateur = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });

  // ---------- Fenêtre principale ----------
  console.log("Fenêtre principale");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 });
    await page.waitForTimeout(600);
    verifier((await page.textContent("#etat-appli")).includes("Prêt"), "état « Prêt »");
    verifier((await page.textContent("#version")) === "v0.47", "version affichée v0.47");
    const team = await page.textContent("#team");
    verifier(team.includes("Cra") && team.includes("Eni") && team.includes("Enu"), "team affichée (Cra, Eni, Enu)");
    verifier((await page.textContent("#almanax")).includes("7 × Plume de Tofu"), "almanax du jour affiché");
    verifier(await page.isVisible("#banniere-maj"), "bandeau de mise à jour visible");
    verifier((await page.textContent("#banniere-maj")).includes("0.37"), "bandeau annonce la 0.37");
    verifier(await page.isVisible("#banniere-maj button:has-text('Installer maintenant')"), "bouton « Installer maintenant »");
    verifier((await appels(page, "vient_d_etre_mis_a_jour")).length === 1, "demande au démarrage si on sort d'une mise à jour");
    await page.click("#quoi-de-neuf");
    const neuf = await page.textContent("#panneau-neuf");
    verifier(neuf.includes("Version 0.33") && neuf.includes("vraie base de chasse"), "« Quoi de neuf » montre la 0.33");
    await page.screenshot({ path: CAPT + "/1-principale-quoi-de-neuf.png" });
    await page.click("#panneau-neuf button.lien");
    await page.click("#enregistrer");
    await page.waitForTimeout(200);
    const enr = await appels(page, "enregistrer_config");
    verifier(enr.length === 1 && enr[0].config.persos.length === 3, "Enregistrer envoie la team complète");
    // La barre coche la chasse : la case de la fenêtre principale suit.
    await page.evaluate(() => window.__declencher("config-maj", Object.assign({}, window.__dernier || {}, { persos: [{ nom: "Cra", actif: true }, { nom: "Eni", actif: true }, { nom: "Enu", actif: false }], chasse_visible: true, barre_visible: false, pl_visible: true, guide_visible: false, opacite_guide: 80 })));
    await page.waitForTimeout(100);
    verifier(await page.isChecked("#chasse-visible"), "case chasse cochée après config-maj");
    verifier(!(await page.isChecked("#barre")), "case barre décochée après config-maj (icône près de l'horloge)");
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

  // ---------- Mise à jour : version non installable, et premier lancement après une mise à jour ----------
  console.log("Mise à jour (cas particuliers)");
  {
    const contexte = await navigateur.newContext({ viewport: { width: 800, height: 740 }, locale: "fr-FR" });
    const page = await contexte.newPage();
    const erreurs = [];
    page.on("pageerror", (e) => erreurs.push("pageerror: " + e.message));
    await page.addInitScript({ content: "window.__majManuelle = true; window.__apresMaj = true;" });
    await page.addInitScript({ content: `(${stub.trim()})(${JSON.stringify({ dofus })});` });
    await page.goto("file://" + path.join(UI, "index.html"));
    await page.waitForTimeout(1000);
    verifier(!(await page.isVisible("#banniere-maj button:has-text('Installer maintenant')")) && await page.isVisible("#banniere-maj button:has-text('Télécharger')"), "sans zip joint : seulement « Télécharger »");
    verifier((await page.textContent("#message")).includes("version 0.47 installée"), "après une mise à jour : « version 0.47 installée ✓ »");
    verifier((await page.textContent("#panneau-neuf")).includes("Mise à jour en un clic"), "après une mise à jour : « Quoi de neuf » ouvert");
    await page.screenshot({ path: CAPT + "/2e-apres-maj.png" });
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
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
    const { page, erreurs, contexte } = await ouvrir(navigateur, "barre.html", { width: 460, height: 80 });
    await page.waitForTimeout(400);
    const noms = await page.$$eval("#persos .perso .nom", (l) => l.map((n) => n.textContent));
    verifier(JSON.stringify(noms) === JSON.stringify(["Cra", "Eni"]), "barre : Cra et Eni (Enu est de côté) → " + JSON.stringify(noms));
    verifier((await page.getAttribute("#persos .perso:first-child", "class")).includes("actif"), "Cra en surbrillance (perso devant)");
    await page.click("#persos .perso:nth-child(2)");
    await page.waitForTimeout(100);
    verifier(JSON.stringify(await appels(page, "aller_a")) === JSON.stringify([{ nom: "Eni" }]), "clic sur Eni → aller_a(Eni)");
    verifier((await page.getAttribute("#persos .perso:nth-child(2)", "class")).includes("actif"), "Eni passe en surbrillance");
    verifier((await appels(page, "ajuster_barre")).length >= 1, "la barre demande sa taille");
    await page.screenshot({ path: CAPT + "/3-barre.png" });
    await page.click("#b-noms");
    await page.waitForTimeout(100);
    verifier(JSON.stringify((await appels(page, "reglage_barre"))[0]) === JSON.stringify({ compacte: true, verticale: false }), "bouton A → barre compacte");
    await page.click("#b-guide");
    verifier(JSON.stringify((await appels(page, "afficher_guide"))[0]) === JSON.stringify({ visible: false }), "bouton G → cache le guide (il était visible)");
    await page.screenshot({ path: CAPT + "/3-barre-compacte.png" });
    // Taille des fenêtres en jeu : la barre rétrécit et redemande sa taille.
    const avant = (await appels(page, "ajuster_barre")).slice(-1)[0];
    await page.evaluate(() => window.__declencher("taille-jeu", 0.8));
    await page.waitForTimeout(150);
    const apres = (await appels(page, "ajuster_barre")).slice(-1)[0];
    verifier(apres && avant && apres.largeur < avant.largeur, "taille 80 % → la barre rétrécit (" + (avant && avant.largeur) + " → " + (apres && apres.largeur) + " px)");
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
    await page.screenshot({ path: CAPT + "/11-chasse-indice.png", fullPage: true });
    await page.click("#rep button:has-text('Copier /travel')");
    await page.waitForTimeout(100);
    verifier((await appels(page, "copier")).some((x) => x.texte === "/travel -23 -36"), "/travel de l'indice copié");
    await page.click("button:has-text(\"C'est bon\")");
    await page.waitForTimeout(300);
    verifier((await page.textContent("#contenu")).includes("[-23,-36]"), "position avancée sur l'indice trouvé");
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
    // Ctrl+Entrée dans la calculatrice ne compte rien.
    await page.click("button.onglet:has-text('Calcul')");
    const avant = (await dernier()).session.combats;
    await page.keyboard.press("Control+Enter");
    verifier((await dernier()).session.combats === avant, "Ctrl+Entrée ne compte pas de combat depuis la calculatrice");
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
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // Fenêtre principale : réglage du raccourci de recherche.
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "index.html", { width: 800, height: 740 });
    await page.waitForTimeout(500);
    verifier((await page.inputValue("#r-recherche")) === "Ctrl + Espace", "raccourci de recherche affiché « Ctrl + Espace »");
    await page.click("#ouvrir-recherche");
    await page.waitForTimeout(50);
    verifier((await appels(page, "ouvrir_recherche")).length === 1, "bouton « essayer » ouvre la recherche");
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  await navigateur.close();
  console.log(`\n${reussis} vérifications réussies, ${echecs} en échec.`);
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
