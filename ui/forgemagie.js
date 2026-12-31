// Assistant de forgemagie + simulateur (0.60, demande de Kevin : « un truc qui me guide et qui me
// dit quoi faire exactement », « avec des vrais stuff »).
//
// Les équipements et le poids de chaque caractéristique viennent de DofusDB (données du jeu) :
// commandes fm_chercher / fm_objet. Les poids et règles (puits, limite d'over à 101 de poids,
// exo PA/PM/PO ~1 %) sont recoupés sur deux sources publiques (JeuxOnline, Gamosaurus).
// Les chances, elles, ne sont pas publiées par le jeu : ce sont des ESTIMATIONS, affichées comme
// telles. Rien n'est envoyé au jeu : l'appli conseille, le joueur passe ses runes lui-même.
(() => {
  const invoke = (c, a) => window.__TAURI__.core.invoke(c, a);
  const $ = (id) => document.getElementById(id);
  const section = $("section-forgemagie");
  if (!section) return;
  const CLE = "fm-etat";

  // Runes de chaque caractéristique (effectId DofusDB → abréviation, puissances base/Pa/Ra).
  const RUNES = {
    118: ["Fo", [1, 3, 10]], 119: ["Age", [1, 3, 10]], 123: ["Cha", [1, 3, 10]], 126: ["Ine", [1, 3, 10]],
    125: ["Vi", [5, 15, 50]], 124: ["Sa", [1, 3, 10]], 138: ["Pui", [1, 3, 10]], 174: ["Ini", [10, 30, 100]],
    158: ["Pod", [10, 30, 100]], 176: ["Prospe", [1, 3]], 111: ["Ga Pa", [1]], 128: ["Ga Pme", [1]],
    117: ["Po", [1]], 182: ["Invo", [1]], 115: ["Cri", [1]], 112: ["Do", [1]], 178: ["So", [1]],
  };
  // Exo possibles (ligne que l'objet n'a pas) : poids d'après les données du jeu.
  const EXOS = [
    { effet: 111, nom: "PA", poids: 100, chance: 0.01 },
    { effet: 128, nom: "PM", poids: 90, chance: 0.01 },
    { effet: 117, nom: "Portée", poids: 51, chance: 0.01 },
    { effet: 182, nom: "Invocation", poids: 30, chance: 0.03 },
  ];
  const LIMITE_OVER = 101;      // poids maximum d'une ligne, sauf si le jet du jeu va plus haut

  let objet = null;              // { id, nom, niveau, image, lignes:[{effet,nom,min,max,poids,carac}] }
  let valeurs = {};              // effet → valeur actuelle
  let cibles = {};               // effet → valeur visée
  let exos = [];                 // effets exo ajoutés
  let puits = 0;
  let simulation = false;
  let historique = [];
  let choisie = null;            // { effet, puissance } : rune survolée / choisie pour les chances

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
  const arrondi = (x) => Math.round(x * 10) / 10;

  function sauver() {
    if (!objet) return;
    localStorage.setItem(CLE, JSON.stringify({ objet, valeurs, cibles, exos, puits, simulation }));
  }
  function charger() {
    try {
      const e = JSON.parse(localStorage.getItem(CLE) || "null");
      if (e && e.objet) ({ objet, valeurs, cibles, exos, puits, simulation } = { exos: [], puits: 0, simulation: false, ...e });
    } catch (_) {}
  }

  // Toutes les lignes de travail : celles de l'objet + les exo ajoutés.
  function lignes() {
    const l = (objet ? objet.lignes : []).map((x) => ({ ...x, exo: false }));
    for (const id of exos) {
      const e = EXOS.find((x) => x.effet === id);
      if (e && !l.some((x) => x.effet === id)) l.push({ effet: id, nom: gameText.stat(e.nom), min: 0, max: 0, poids: e.poids, exo: true });
    }
    return l;
  }
  const malus = (l) => l.poids < 0;
  const poidsPoint = (l) => Math.abs(l.poids);
  function valeur(l) { return valeurs[l.effet] ?? (l.exo ? 0 : Math.round((l.min + l.max) / 2)); }
  function limite(l) {
    if (l.exo) return 1;
    if (malus(l)) return 0;
    return Math.max(l.max, Math.floor(LIMITE_OVER / poidsPoint(l)));
  }
  function poidsLigne(l, v = valeur(l)) { return malus(l) ? 0 : Math.max(0, v) * poidsPoint(l); }
  function poidsTotal() { return lignes().reduce((a, l) => a + poidsLigne(l), 0); }
  function poidsMax() { return (objet ? objet.lignes : []).reduce((a, l) => a + (malus(l) ? 0 : l.max * poidsPoint(l)), 0); }

  function runesDe(l) {
    if (malus(l)) return []; // un malus : on n'y touche pas (le remonter coûte cher pour rien)
    const r = RUNES[l.effet];
    if (r) return r[1].map((p, i) => ({ nom: (i === 0 ? "" : i === 1 ? "Pa " : "Ra ") + r[0], puissance: p }));
    const pp = poidsPoint(l);
    const tiers = [4, 5, 7].includes(pp) ? [1, 3] : [1];
    return tiers.map((p, i) => ({ nom: (i ? "Pa " : "") + "Rune " + l.nom, puissance: p }));
  }
  function poidsRune(l, puissance) {
    const w = puissance * poidsPoint(l);
    return malus(l) ? w / 2 : w;
  }

  // ---------- Chances (estimation) ----------
  function chances(l, puissance) {
    const v = valeur(l);
    const apres = v + puissance;
    if (!Number.isFinite(apres) || !Number.isFinite(l.poids) || l.poids <= 0 || puissance <= 0 || apres > limite(l)) return { sc: 0, neutre: 0, echec: 1, impossible: true };
    const remplissage = Math.min(1.2, poidsMax() ? poidsTotal() / poidsMax() : 0);
    let sc;
    if (l.exo) {
      sc = EXOS.find((x) => x.effet === l.effet)?.chance ?? 0.01;
      return { sc, neutre: 0, echec: 1 - sc, impossible: false };
    } else if (malus(l) || apres <= l.max) {
      sc = 0.62 - 0.32 * remplissage - 0.18 * (l.max > 0 ? Math.max(0, v) / l.max : 0);
      sc = Math.min(0.7, Math.max(0.08, sc));
    } else {
      const lim = limite(l);
      if (apres > lim) return { sc: 0, neutre: 0, echec: 1, impossible: true };
      sc = 0.16 * (1 - (v - l.max) / Math.max(1, lim - l.max));
      sc = Math.max(0.02, sc);

    }
    const reste = 1 - sc;
    return { sc, neutre: reste * 0.5, echec: reste * 0.5, impossible: false };
  }

  // ---------- Simulation d'un coup ----------
  // Retire « w » de poids aux autres lignes : puits d'abord, puis over et exo, puis les lignes de
  // même poids que la rune, sinon les autres. Le trop-perdu part dans le puits.
  function perdre(cible, w) {
    let reste = w;
    const pris = Math.min(puits, reste);
    puits -= pris; reste -= pris;
    const pertes = [];
    let garde = 0;
    while (reste > 0.0001 && garde++ < 50) {
      const autres = lignes().filter((l) => l.effet !== cible.effet && !malus(l) && valeur(l) > 0);
      if (!autres.length) break;
      const over = autres.filter((l) => l.exo || valeur(l) > l.max);
      const meme = autres.filter((l) => poidsPoint(l) === poidsPoint(cible));
      const choix = over.length ? over : meme.length ? meme : autres;
      const l = choix[Math.floor(Math.random() * choix.length)];
      const pts = Math.min(valeur(l), Math.max(1, Math.ceil(reste / poidsPoint(l))));
      valeurs[l.effet] = valeur(l) - pts;
      const perdu = pts * poidsPoint(l);
      pertes.push("-" + pts + " " + l.nom);
      if (perdu > reste) puits += perdu - reste;
      reste -= perdu;
    }
    return pertes;
  }

  function passer(l, rune) {
    const c = chances(l, rune.puissance);
    if (c.impossible) { noter("⛔ " + rune.nom + " : au-delà de la limite de la ligne", "echec"); return; }
    const w = poidsRune(l, rune.puissance);
    const tirage = Math.random();
    const avant = valeur(l);
    if (tirage < c.sc) {
      valeurs[l.effet] = avant + rune.puissance;

      noter("✨ Succès critique : +" + rune.puissance + " " + l.nom, "sc");
    } else if (tirage < c.sc + c.neutre) {
      valeurs[l.effet] = avant + rune.puissance;
      const p = perdre(l, w);
      noter("➖ Succès neutre : +" + rune.puissance + " " + l.nom + (p.length ? " ; " + p.join(", ") : ""), "neutre");
    } else {
      const p = perdre(l, w);
      noter("✖ Échec : " + (p.length ? p.join(", ") : "rien de perdu (puits)"), "echec");
    }
    if (l.exo && valeur(l) <= 0) valeurs[l.effet] = 0;
    sauver();
    dessiner();
  }
  function noter(t, genre) {
    historique.unshift({ t, genre });
    historique = historique.slice(0, 12);
  }

  // ---------- Assistant : la prochaine rune à passer ----------
  function plan() {
    const etapes = [];
    for (const l of lignes()) {
      const v = valeur(l);
      const cible = cibles[l.effet] ?? (l.exo ? 0 : malus(l) ? l.max * 0 : l.max);
      const objectif = malus(l) ? Math.min(cible, 0) : cible;
      const manque = malus(l) ? -v - 0 : objectif - v;
      if (malus(l)) continue; // les malus : on ne conseille pas de les remonter (coûteux)
      if (manque <= 0) continue;
      const runes = runesDe(l);
      // La plus grosse rune qui ne dépasse pas ce qui manque ; en over, toujours la plus petite.
      let rune = runes[0];
      if (v < l.max) for (const r of runes) if (r.puissance <= manque && v + r.puissance <= l.max) rune = r;
      etapes.push({ l, rune, manque, poids: poidsPoint(l) });
    }
    // Les caractéristiques lourdes d'abord : les perdre plus tard coûte plus cher.
    etapes.sort((a, b) => b.poids - a.poids || b.manque - a.manque);
    return etapes;
  }

  // ---------- Affichage ----------
  const zoneObjet = $("fm-objet");
  function dessiner() {
    zoneObjet.replaceChildren();
    if (!objet) { zoneObjet.append(el("p", "note", "Cherche un équipement ci-dessus (nom, même sans accents).")); return; }
    const tete = el("div", "fm-tete");
    if (objet.image) { const img = el("img"); img.src = objet.image; img.alt = ""; img.addEventListener("error", () => img.remove()); tete.append(img); }
    if(!objet.image)panierCommun.image(tete,objet.id);
    const titre = el("div", "fm-titre");
    titre.append(el("strong", "", objet.nom), el("span", "note", "niveau " + objet.niveau));
    tete.append(titre);
    const mode = el("div", "fm-mode");
    for (const [val, txt, aide] of [[false, "Mon objet", "Tu recopies les valeurs de ton objet après chaque rune passée en jeu"], [true, "Simulateur", "Essai sans risque : chaque clic sur une rune tire un résultat au hasard"]]) {
      const b = el("button", simulation === val ? "actif" : "", txt);
      b.title = aide;
      b.addEventListener("click", () => { simulation = val; sauver(); dessiner(); });
      mode.append(b);
    }
    tete.append(mode);
    zoneObjet.append(tete);

    // Jauges : poids de l'objet et puits.
    const W = poidsTotal(), Wm = poidsMax();
    const jauges = el("div", "fm-jauges");
    const j1 = el("div", "fm-jauge");
    j1.append(el("span", "note", "Poids de l'objet"), el("b", "", arrondi(W) + " / " + arrondi(Wm)));
    const barre = el("div", "fm-barre"); const plein = el("div"); plein.style.width = Math.min(100, Wm ? (100 * W) / Wm : 0) + "%"; barre.append(plein); j1.append(barre);
    const j2 = el("div", "fm-jauge puits");
    j2.append(el("span", "note", "Puits (reliquat)"), el("b", "", arrondi(puits)));
    const pi = el("input"); pi.type = "number"; pi.min = "0"; pi.step = "1"; pi.value = arrondi(puits); pi.title = "Ton puits actuel (tu le calcules à chaque échec : poids perdu − poids de la rune)";
    pi.addEventListener("change", () => { puits = Math.max(0, Number(pi.value) || 0); sauver(); dessiner(); });
    if (!simulation) j2.append(pi);
    jauges.append(j1, j2);
    zoneObjet.append(jauges);

    // Lignes.
    const table = el("div", "fm-lignes");
    for (const l of lignes()) {
      const ligne = el("div", "fm-ligne" + (l.exo ? " exo" : "") + (malus(l) ? " malus" : ""));
      const v = valeur(l);
      const nom = el("div", "fm-nom");
      nom.append(el("span", "", (malus(l) ? "− " : "") + l.nom));
      nom.append(el("span", "note", l.exo ? "exo · poids " + l.poids : (malus(l) ? "malus " : "jet ") + l.min + (l.max !== l.min ? "–" + l.max : "") + " · poids " + poidsPoint(l)));
      const champ = el("input"); champ.type = "number"; champ.value = malus(l) ? -Math.abs(v) : v;
      champ.title = "Valeur actuelle sur ton objet";
      champ.disabled = simulation;
      champ.addEventListener("change", () => { valeurs[l.effet] = malus(l) ? Math.abs(Number(champ.value) || 0) * 1 : Number(champ.value) || 0; sauver(); dessiner(); });
      const etat = el("div", "fm-etat");
      if (!malus(l)) {
        const max = l.exo ? 1 : l.max;
        const p = el("div", "fm-mini"); const d = el("div"); d.style.width = Math.min(100, max ? (100 * Math.max(0, v)) / max : 0) + "%";
        if (v > l.max && !l.exo) d.className = "over";
        p.append(d); etat.append(p);
        if (v > l.max && !l.exo) etat.append(el("span", "fm-badge over", "over +" + (v - l.max)));
        else if (v === l.max && !l.exo) etat.append(el("span", "fm-badge max", "jet max"));
      }
      const runes = el("div", "fm-runes");
      for (const r of runesDe(l)) {
        const b = el("button", "fm-rune" + (choisie && choisie.effet === l.effet && choisie.puissance === r.puissance ? " choisie" : ""), r.nom);
        panierCommun.image(b,window.iconesRunes[r.nom.toLowerCase()]);
        const c = chances(l, r.puissance);
        b.title = r.nom + " (+" + r.puissance + ", poids " + arrondi(poidsRune(l, r.puissance)) + ")" + (c.impossible ? " : dépasse la limite de la ligne" : "");
        if (c.impossible) b.disabled = true;
        b.addEventListener("mouseenter", () => { choisie = { effet: l.effet, puissance: r.puissance }; dessinerConseil(); });
        b.addEventListener("click", () => {
          choisie = { effet: l.effet, puissance: r.puissance };
          if (simulation) passer(l, r); else dessiner();
        });
        runes.append(b);
      }
      if (l.exo) {
        const x = el("button", "fm-retirer", "✕"); x.title = "Retirer cet exo";
        x.addEventListener("click", () => { exos = exos.filter((e) => e !== l.effet); delete valeurs[l.effet]; sauver(); dessiner(); });
        runes.append(x);
      }
      ligne.append(nom, champ, etat, runes);
      table.append(ligne);
    }
    zoneObjet.append(table);

    const barreExo = el("div", "fm-exos");
    barreExo.append(el("span", "note", "Tenter un exo :"));
    for (const e of EXOS) {
      if (lignes().some((l) => l.effet === e.effet)) continue;
      const b = el("button", "", "+ " + e.nom);
      b.title = "Ajoute une ligne " + e.nom + " que l'objet n'a pas (simulation théorique)";
      b.addEventListener("click", () => { exos.push(e.effet); valeurs[e.effet] = 0; sauver(); dessiner(); });
      barreExo.append(b);
    }
    zoneObjet.append(barreExo);

    const conseil = el("div", "fm-conseil");
    conseil.id = "fm-conseil";
    zoneObjet.append(conseil);
    dessinerConseil();

    if (simulation) {
      const actions = el("div", "fm-actions");
      const hasard = el("button", "", "🎲 Nouveau jet au hasard");
      hasard.addEventListener("click", () => { nouveauJet(true); });
      const max = el("button", "", "Jet parfait");
      max.addEventListener("click", () => { nouveauJet(false); });
      actions.append(hasard, max);
      zoneObjet.append(actions);
      const h = el("ol", "fm-historique");
      for (const x of historique) h.append(el("li", x.genre, x.t));
      if (historique.length) zoneObjet.append(h);
    }
  }

  function barreChance(libelle, part, cls) {
    const d = el("div", "fm-chance " + cls);
    d.append(el("span", "", libelle));
    const b = el("div", "fm-barre"); const p = el("div"); p.style.width = Math.round(part * 100) + "%"; b.append(p);
    d.append(b, el("b", "", Math.round(part * 100) + " %"));
    return d;
  }

  // Comptages saisis par le joueur, indépendants du générateur aléatoire.
  function mesures(l,rune) {
    const bloc=el("details","fm-regles");
    const cle=["fm-observations",objet.id,l.effet,rune.puissance,valeur(l),l.exo,arrondi(puits),arrondi(poidsTotal())].join("/");
    bloc.append(el("summary","","Mes essais réels pour ce jet et cette rune"));
    bloc.append(el("p","note","Même équipement, caractéristique, jet, puissance, puits et poids total. Ne compte que les essais réalisés dans le jeu."));
    let chiffres;
    try { chiffres=JSON.parse(localStorage.getItem(cle)); } catch (_) {}
    const champs=["Critiques","Neutres","Échecs"].map((nom,i)=>{
      const label=el("label","case",nom+" ");
      const champ=el("input");
      Object.assign(champ,{type:"number",min:"0",max:"1000000",step:"1",value:chiffres?.[i]??0});
      champ.style.width="7em";label.append(champ);bloc.append(label);return champ;
    });
    const resume=el("p","note");bloc.append(resume);
    function calcul(sauver){
      if(champs.some(c=>!c.validity.valid || c.value==="")){resume.textContent="Entre trois nombres entiers positifs ou nuls.";return;}
      const [sc,sn,e]=champs.map(c=>c.valueAsNumber),n=sc+sn+e;
      if(sauver)localStorage.setItem(cle,JSON.stringify([sc,sn,e]));
      if(!n){resume.textContent="Aucune observation pour ce réglage.";return;}
      const p=(sc+sn)/n,z=1.96,d=1+z*z/n,centre=(p+z*z/(2*n))/d;
      const marge=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/d;
      const pct=x=>Math.round(Math.min(1,Math.max(0,x))*100)+" %";
      resume.textContent=(sc+sn)+" réussites sur "+n+" ("+pct(p)+"). Intervalle de Wilson à 95 % : "+pct(centre-marge)+" à "+pct(centre+marge)+". Valable pour des essais comparables et indépendants. Aucun taux officiel.";
    }
    const annuler=el("button","bouton-texte","Annuler la dernière saisie");
    let precedent=null;
    annuler.disabled=true;
    champs.forEach(c=>c.addEventListener("focus",()=>{
      precedent=champs.map(x=>x.value);
    }));
    champs.forEach(c=>c.addEventListener("input",()=>{
      annuler.disabled=!precedent;calcul(true);
    }));
    annuler.addEventListener("click",()=>{
      if(!precedent)return;
      champs.forEach((c,i)=>c.value=precedent[i]);
      precedent=null;annuler.disabled=true;calcul(true);
    });
    bloc.append(annuler);calcul(false);
    return bloc;
  }

  function dessinerConseil() {
    const z = $("fm-conseil");
    if (!z) return;
    z.replaceChildren();
    const etapes = plan();
    const tete = el("div", "fm-conseil-titre", etapes.length ? "🧭 Prochaine étape" : "✔ Objet au jet visé");
    z.append(tete);
    let cible = null, rune = null;
    if (choisie) {
      cible = lignes().find((l) => l.effet === choisie.effet);
      rune = cible && runesDe(cible).find((r) => r.puissance === choisie.puissance);
    }
    if (!cible && etapes.length) { cible = etapes[0].l; rune = etapes[0].rune; }
    if (etapes.length) {
      const e = etapes[0];
      const p = el("p", "fm-etape");
      p.append(/^Rune/.test(e.rune.nom) ? "Passe une " : "Passe une rune ", el("strong", "", e.rune.nom), " sur ", el("strong", "", e.l.nom),
        " (" + valeur(e.l) + " → " + (valeur(e.l) + e.rune.puissance) + ", il manque " + e.manque + ").");
      z.append(p);
      if (etapes.length > 1) {
        const suite = el("p", "note", "Ensuite : " + etapes.slice(1, 4).map((x) => x.l.nom + " (" + x.rune.nom + ")").join(" · ") + (etapes.length > 4 ? "…" : ""));
        z.append(suite);
      }
    } else if (objet) {
      z.append(el("p", "note", "Toutes les lignes sont à leur valeur visée. Pour aller plus loin : un over (au-delà du jet max) ou un exo, avec un puits pour limiter la casse."));
    }
    if (cible && rune) {
      const c = chances(cible, rune.puissance);
      const bloc = el("details", "fm-chances");
      bloc.open=simulation;
      bloc.append(el("summary", "note", "Scénario de simulation pour " + rune.nom + " sur " + cible.nom + " :"));
      if (c.impossible) bloc.append(el("div", "fm-alerte", "Impossible : la ligne dépasserait sa limite (poids 101)."));
      else bloc.append(barreChance("Succès critique", c.sc, "sc"), barreChance("Succès neutre", c.neutre, "neutre"), barreChance("Échec", c.echec, "echec"));
      bloc.append(el("div","note","Hypothèses du simulateur uniquement. Taux réels inconnus. Le puits absorbe les pertes sans augmenter les chances. Hors exo, le reste après succès critique est réparti à parts égales par convention."));
      z.append(bloc);
      if(!simulation && !c.impossible) z.append(mesures(cible,rune));
    }
    const regles = el("details", "fm-regles");
    regles.append(el("summary", "", "Les règles à connaître (5)"));
    const ul = el("ul");
    for (const t of [
      "Succès critique : la rune passe, rien n'est perdu. Succès neutre : elle passe mais une autre ligne baisse. Échec : elle ne passe pas et une ligne baisse.",
      "Le puits : quand une ligne lourde saute pour une rune légère, la différence (poids perdu − poids de la rune) est gardée et absorbe les pertes suivantes. Il disparaît si l'objet est échangé, mis en vente ou rangé dans la monture.",
      "Commence par les caractéristiques les plus lourdes (PA, PM, Portée, Dommages…) et finis par les légères : une perte coûte moins cher à réparer.",
      "Une ligne ne dépasse pas 101 de poids (ex. 505 Vitalité, 101 Force), sauf si son jet normal va plus haut. Les over et les exo sautent en premier en cas d'échec.",
      "Loin du max : runes Ra ou Pa. Près du max : rune de base, pour ne pas dépasser et casser le reste.",
    ]) ul.append(el("li", "", t));
    regles.append(ul, el("p", "note", "Poids : données du jeu (DofusDB). Règles recoupées sur JeuxOnline et Gamosaurus. Les pourcentages illustrent le modèle local et ne prédisent pas les jets du jeu."));
    z.append(regles);
  }

  function nouveauJet(hasard) {
    valeurs = {};
    for (const l of objet.lignes) valeurs[l.effet] = hasard ? l.min + Math.floor(Math.random() * (l.max - l.min + 1)) : l.max;
    exos = []; puits = 0; historique = []; choisie = null;
    sauver(); dessiner();
  }

  let derniereOuverture=0;
  const recents=[];
  function memoriserObjet(id){
    const index=recents.findIndex(o=>o.id===id);
    if(index>=0)recents.splice(index,1);
    recents.unshift({id,nom:objet.nom});recents.splice(5);
    const zone=$("fm-recents");zone.replaceChildren();
    if(recents.length<2)return;
    zone.append(el("small","","Revoir un équipement • nouveau jet"));
    for(const o of recents.slice(1)){
      const b=el("button","bouton-texte",gameText.item(o.id,o.nom));
      panierCommun.image(b,o.id);
      b.onclick=()=>{++numero;clearTimeout(minuteur);resultats.replaceChildren();champ.value=gameText.item(o.id,o.nom);ouvrir(o.id)};
      zone.append(b);
    }
  }
  async function ouvrir(id) {
    const version=++derniereOuverture;
    try {
      const resultat=await invoke("fm_objet", { id });
      if(version!==derniereOuverture)return;
      objet=resultat;memoriserObjet(id);
      if(gameText.en)objet={...objet,nom:gameText.item(id,objet.nom),lignes:objet.lignes.map(l=>({...l,nom:gameText.stat(l.nom)}))};
    } catch (e) { if(version!==derniereOuverture)return; zoneObjet.replaceChildren(el("p", "note", "Objet indisponible : " + e)); return; }
    valeurs = {}; cibles = {}; exos = []; puits = 0; historique = []; choisie = null;
    for (const l of objet.lignes) valeurs[l.effet] = Math.round((l.min + l.max) / 2);
    sauver(); dessiner();
  }

  // Recherche d'un équipement.
  const champ = $("fm-recherche");
  const resultats = $("fm-resultats");
  let minuteur = 0, numero = 0;
  champ.addEventListener("input", () => {
    const n=++numero;resultats.replaceChildren();
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {

      const t = champ.value.trim();
      if (t.length < 2) { resultats.replaceChildren(); return; }
      let liste = [];
      try { const local=gameText.search(t,true);
        liste = local.length?local.map(i=>({id:i.ankama_id,nom:i.name,niveau:i.level})):await invoke("fm_chercher", { texte: t }); } catch (e) { if(n!==numero)return; resultats.replaceChildren(el("li", "note", String(e))); return; }
      if (n !== numero) return;
      resultats.replaceChildren();
      if (!liste.length) resultats.append(el("li", "note", "Aucun équipement trouvé."));
      for (const o of liste.slice(0, 12)) {
        const li = el("li");
        const b = el("button", "fm-resultat");
        if (o.image) { const img = el("img"); img.src = o.image; img.alt = ""; img.loading = "lazy"; img.addEventListener("error", () => img.remove()); b.append(img); }
        if(!o.image)panierCommun.image(b,o.id);
        b.append(el("span", "", gameText.item(o.id,o.nom)), el("span", "note", "niv. " + o.niveau));
        b.addEventListener("click", () => { resultats.replaceChildren(); champ.value = gameText.item(o.id,o.nom); ouvrir(o.id); });
        li.append(b);
        resultats.append(li);
      }
    }, 300);
  });

  charger();
  dessiner();
  window.__forgemagie = { ouvrir, passer: (effet, i) => { const l = lignes().find((x) => x.effet === effet); passer(l, runesDe(l)[i || 0]); }, etat: () => ({ objet, valeurs, puits, plan: plan().map((e) => [e.l.nom, e.rune.nom]) }) };
})();
