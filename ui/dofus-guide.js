// Guide des Dofus (0.60, demande de Kevin) : toutes les séries de quêtes qui mènent aux Dofus,
// dans l'ordre, avec la première quête à faire bien en vue. Les quêtes et leurs prérequis viennent
// de DofusDB (critères Qf= des quêtes), recoupés avec les dossiers de JeuxOnline. L'avancement
// vient des quêtes que TU as marquées terminées dans le guide : Kompagnon ne valide rien à ta place.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-dofus")) return;
  const { invoke } = window.__TAURI__.core;

  // [id DofusDB, nom, niveau]
  const SERIES = [
    { cle: "intro", nom: "Mais où sont les Dofus ?", couleur: "#c9a86a", niveau: 30,
      debut: "Commence à Astrub [4,-19] (prérequis : « Balade en forêt »). Indispensable : elle ouvre toutes les séries des Dofus primordiaux, auprès de Mériana [-6,-3].",
      quetes: [[2192, "Le réceptacle des Dofus", 30], [2193, "Un sage parmi les sages", 40], [2194, "Protection divine", 40],
        [2195, "Voir le Dark Vlad et mourir... ou pas", 40], [1462, "La magicienne des marécages", 40]] },
    { cle: "ocre", nom: "Dofus Ocre", couleur: "#d9a441", niveau: 40,
      debut: "Une seule quête, longue : capturer les âmes des archimonstres. À mener en parallèle des autres séries.",
      quetes: [[439, "L'éternelle moisson", 40]] },
    { cle: "emeraude", nom: "Dofus Émeraude", couleur: "#3fbf7f", niveau: 45, apres: "intro",
      debut: "Après « La magicienne des marécages », Mériana propose la recherche du Dofus Émeraude.",
      quetes: [[1463, "Retourner voir le Dark Vlad, toujours sans mourir", 45], [1464, "Qui botte le cul des Culs Bottés ?", 50],
        [1465, "Le voleur d'âmes", 50], [1466, "L'amour perdu de Nabur", 90], [1467, "Naissance d'une vocation", 100],
        [1469, "Les bandits de Cania", 100], [1470, "Draconanthropie", 100], [1471, "Ultime réminiscence", 120]] },
    { cle: "pourpre", nom: "Dofus Pourpre", couleur: "#b04fd0", niveau: 110, apres: "intro",
      debut: "Après « La magicienne des marécages », dès le niveau 90 (110 conseillé) : renseigne-toi au bouquiniste d'Astrub.",
      quetes: [[1521, "Le livre des Taures", 110], [1522, "Taures et détours", 120], [1523, "Le trésor de Totankama", 130],
        [1524, "Il faut battre le lait quand il est chaud", 130], [1525, "Regrets d'éternailes", 130], [1526, "L'anneau de Tot", 130],
        [1527, "Comment perdre ses plumes", 130], [1528, "Une âme en peine", 130], [1529, "Le pouvoir derrière le trône", 130]] },
    { cle: "turquoise", nom: "Dofus Turquoise", couleur: "#3ab7c9", niveau: 100, apres: "intro",
      debut: "Après « La magicienne des marécages », chez Mériana [-6,-3] (niveau 80 minimum, 150 conseillé pour la suite).",
      quetes: [[1653, "Plongeon et dragon", 100], [1654, "Extinction des feux", 140], [1656, "On dirait le Sud", 140],
        [1665, "L'ombre et la proie", 140], [1657, "La méchante sorcière de l'Est", 150], [1660, "La bénédiction de Viti", 140],
        [1658, "Autel du Nord", 160], [1661, "La bénédiction de Thomahon", 150], [1659, "Il était une foi dans l'Ouest", 180],
        [1662, "La bénédiction de Foluk", 170], [1663, "Une âme en colère", 180]] },
    { cle: "ebene", nom: "Dofus Ébène", couleur: "#6b6f86", niveau: 120, apres: "intro",
      debut: "Chez Mériana [-6,-3], niveau 120, après « La magicienne des marécages » et le succès « Promenons-nous dans les bois ».",
      quetes: [[2035, "L'épée du rocher", 120], [2036, "Le forgeur de légende", 120], [2037, "Jusqu'au bout du rêve", 130],
        [2038, "À la recherche de Crocoburio", 200], [2039, "Le creuset de Mériana", 200], [2040, "Une douloureuse séparation", 200],
        [2041, "Le dragon noir", 200], [2042, "La vengeance du dernier empereur", 200], [2043, "L'œuf de Crocabulia", 200],
        [2044, "Un nouvel héritier", 200]] },
    { cle: "ivoire", nom: "Dofus Ivoire", couleur: "#e8e2cf", niveau: 180, apres: "intro",
      debut: "Niveau 180 minimum, après les quêtes de l'île de Pandala.",
      quetes: [[1905, "Le dragon blanc", 200], [1906, "Examen de passage", 200], [1907, "Le Pays Gris", 200], [1908, "Casse en Enutrosor", 200],
        [1909, "Nordalie", 200], [1911, "Le bonheur est dans le spray", 200], [1912, "Une voix de crystal", 200],
        [1913, "Le mort dans l'âme", 200], [1914, "Le guerrier noir", 200], [1915, "Il est temps de mourir", 200]] },
    { cle: "ambre", nom: "Avant les Élémentaires : le serment de l'ambre", couleur: "#e0903a", niveau: 40, apres: "intro",
      debut: "Série demandée par le jeu avant « La dernière pierre » (niveau 40 au départ, 180 à la fin).",
      quetes: [[2442, "La raison du plus fort", 40], [2443, "Après lui, le déluge", 50], [2444, "Comme un corbac sur sa branche", 90],
        [2445, "Rester planté là", 110], [2446, "Pas de fumée sans feu", 150], [2447, "Quand les esprits s'échauffent", 170],
        [2448, "Le serment de l'ambre", 180]] },
    { cle: "elementaires", nom: "Dofus Élémentaires (Dofusteuse)", couleur: "#c86a4a", niveau: 160, apres: "ambre",
      debut: "Chez Mériana [-6,-3], niveau 160+, avec les Dofus Émeraude, Pourpre, Turquoise et Ocre et « Le serment de l'ambre » terminé.",
      besoin: [1471, 1529, 1663, 439, 2448],
      quetes: [[1782, "La dernière pierre", 180], [1784, "Les coûts du sort", 180], [1785, "Une ombre au tableau", 190],
        [1786, "Un remède draconien", 190], [1787, "Le dragon des eaux", 190], [1788, "Le dragon des vents", 190],
        [1789, "Le dragon des flammes", 190], [1791, "Le dragon des forêts", 190], [1792, "Mississitudes", 200], [1793, "Le destin de Kalisthe", 200]] },
    { cle: "vulbis", nom: "Dofus Vulbis", couleur: "#8fd0ff", niveau: 180,
      debut: "Niveau 180, juste après la première série de quêtes de l'Éliocalypse (Envoyée de Xélor [2,1]).",
      quetes: [[2078, "Amaknanomalie", 200], [2079, "La mère des Dragoeufs", 200], [2080, "Cauchemar infini", 200],
        [2081, "La Nuit-qui-rugit", 200], [2082, "Les raisons de la colère", 200], [2083, "Le temps des secrets", 200]] },
  ];
  window.__seriesDofus = SERIES;

  let progression = {};
  let persoChoisi = null;
  const choix = $("dofus-perso");

  function terminees() {
    const s = progression[persoChoisi];
    return new Set((s && s.terminees) || []);
  }
  function enCours() {
    const s = progression[persoChoisi];
    return s && s.quete ? s.quete.id : null;
  }
  async function ouvrirDansGuide(id, nom) {
    try { localStorage.setItem("guide-ouvrir-quete", JSON.stringify({ id, nom, t: Date.now() })); } catch (_) {}
    try { await invoke("afficher_guide", { visible: true }); } catch (_) {}
  }
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  function dessinerPersos() {
    const noms = Object.keys(progression).filter((p) => p && progression[p]);
    if (!persoChoisi || !noms.includes(persoChoisi)) persoChoisi = noms[0] || null;
    choix.innerHTML = "";
    for (const n of noms) {
      const o = el("option", "", n);
      o.value = n;
      choix.append(o);
    }
    choix.value = persoChoisi || "";
    choix.hidden = noms.length < 2;
  }

  function afficher() {
    const liste = $("dofus-liste");
    liste.innerHTML = "";
    const t = terminees();
    const cours = enCours();
    let prochaineGlobale = null;
    for (const s of SERIES) {
      const faites = s.quetes.filter(([id]) => t.has(id)).length;
      const total = s.quetes.length;
      const prochaine = s.quetes.find(([id]) => !t.has(id));
      const finie = !prochaine;
      const carte = el("article", "dofus-carte" + (finie ? " finie" : ""));
      carte.dataset.serie = s.cle;
      carte.style.setProperty("--dofus", s.couleur);
      const tete = el("header", "dofus-tete");
      tete.append(el("span", "dofus-oeuf"));
      const titre = el("div", "dofus-titre");
      titre.append(el("strong", "", s.nom), el("span", "dofus-niveau", "dès le niveau " + s.niveau));
      tete.append(titre, el("span", "dofus-compte", finie ? "✔ terminé" : faites + " / " + total));
      carte.append(tete);
      const barre = el("div", "dofus-barre");
      const remplie = el("div");
      remplie.style.width = Math.round((faites / total) * 100) + "%";
      barre.append(remplie);
      carte.append(barre);
      carte.append(el("p", "dofus-debut", s.debut));
      if (prochaine) {
        const b = el("button", "dofus-suivante");
        b.append(el("span", "dofus-suivante-lib", faites ? "Prochaine quête" : "Première quête"), el("span", "dofus-suivante-nom", prochaine[1]));
        b.title = "Ouvrir « " + prochaine[1] + " » dans le guide";
        b.addEventListener("click", () => ouvrirDansGuide(prochaine[0], prochaine[1]));
        carte.append(b);
        if (!prochaineGlobale && s.cle !== "ocre") prochaineGlobale = { serie: s.nom, quete: prochaine[1] };
      }
      const det = el("details", "dofus-quetes");
      det.append(el("summary", "", "Toutes les quêtes (" + total + ")"));
      const ol = el("ol");
      for (const [id, nom, niv] of s.quetes) {
        const li = el("li", t.has(id) ? "fait" : id === cours ? "encours" : prochaine && prochaine[0] === id ? "prochaine" : "");
        const lien = el("button", "lien", nom);
        lien.title = "Ouvrir dans le guide";
        lien.addEventListener("click", () => ouvrirDansGuide(id, nom));
        li.append(lien, el("span", "dofus-q-niv", "niv. " + niv));
        ol.append(li);
      }
      det.append(ol);
      carte.append(det);
      liste.append(carte);
    }
    $("dofus-resume").textContent = !persoChoisi
      ? "Ouvre une quête dans le guide avec un perso : son avancement apparaîtra ici."
      : prochaineGlobale ? persoChoisi + " : prochaine étape conseillée → « " + prochaineGlobale.quete + " » (" + prochaineGlobale.serie + ")." : persoChoisi + " : toutes les séries sont terminées ✔";
  }

  async function rafraichir() {
    try { progression = (await invoke("lire_progression")) || {}; } catch (_) {}
    if (!persoChoisi) { try { persoChoisi = await invoke("perso_devant"); } catch (_) {} }
    dessinerPersos();
    afficher();
  }
  choix.addEventListener("change", () => { persoChoisi = choix.value; afficher(); });
  rafraichir();
  setInterval(rafraichir, 15000);
  window.addEventListener("focus", rafraichir);
  window.__guideDofus = { rafraichir };
})();
