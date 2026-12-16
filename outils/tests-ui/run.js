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
    verifier((await page.textContent("#version")) === "v0.33", "version affichée v0.33");
    const team = await page.textContent("#team");
    verifier(team.includes("Cra") && team.includes("Eni") && team.includes("Enu"), "team affichée (Cra, Eni, Enu)");
    verifier((await page.textContent("#almanax")).includes("7 × Plume de Tofu"), "almanax du jour affiché");
    verifier(await page.isVisible("#banniere-maj"), "bandeau de mise à jour visible");
    verifier((await page.textContent("#banniere-maj")).includes("0.34"), "bandeau annonce la 0.34");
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
    await page.evaluate(() => window.__declencher("maj-disponible", { version: "0.34" }));
    await page.waitForTimeout(100);
    verifier((await appels(page, "verifier_maj")).length >= 2, "maj-disponible relance la vérification");
    await page.screenshot({ path: CAPT + "/2-principale.png", fullPage: true });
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
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  // ---------- Guide ----------
  console.log("Guide de quêtes");
  {
    const { page, erreurs, contexte } = await ouvrir(navigateur, "guide.html", { width: 400, height: 640 });
    await page.waitForTimeout(400);
    verifier((await page.textContent("#perso")) === "Cra", "le guide suit le perso devant (Cra)");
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
    const onglets = await page.$$eval("button", (l) => l.map((b) => b.textContent.trim()).filter(Boolean));
    verifier(onglets.some((x) => /Suivi/.test(x)), "onglet « Suivi » présent");
    const suivi = await page.$("button:has-text('Suivi')");
    if (suivi) { await suivi.click(); await page.waitForTimeout(300); await page.screenshot({ path: CAPT + "/15-pl-suivi.png", fullPage: true }); }
    verifier(erreurs.length === 0, "aucune erreur JavaScript" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
    await contexte.close();
  }

  await navigateur.close();
  console.log(`\n${reussis} vérifications réussies, ${echecs} en échec.`);
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
