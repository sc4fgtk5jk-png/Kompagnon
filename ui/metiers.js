// Guide de montée des métiers 1 → 200 (0.60, demande de Kevin).
// Données du jeu (DofusDB) : recettes et leur niveau, ressources à récolter et leur niveau de
// déblocage. Conseil recoupé (JeuxOnline + Gamosaurus) : la recette du plus haut niveau que ton
// métier permet rapporte le plus d'XP, les recettes plus basses beaucoup moins.
(() => {
  const invoke = (c, a) => window.__TAURI__.core.invoke(c, a);
  const $ = (id) => document.getElementById(id);
  if (!$("section-metiers")) return;
  const CLE = "metiers";
  const choix = $("metier-choix");
  const niveau = $("metier-niveau");
  const zone = $("metier-guide");
  const details = {};
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };

  function etat() { try { return { metier: 0, niveaux: {}, ...JSON.parse(localStorage.getItem(CLE) || "{}") }; } catch (_) { return { metier: 0, niveaux: {} }; } }
  function sauver(e) { localStorage.setItem(CLE, JSON.stringify(e)); }

  let serveur=localStorage.getItem("metier-serveur")||"Par défaut";
  let lot=Number(localStorage.getItem("metier-lot"))||1;
  let prix={}, stock={}, dates={};
  function lireTable(cle) {
    try {
      const t=JSON.parse(localStorage.getItem(cle));
      return t && typeof t==="object" && !Array.isArray(t)?t:{};
    } catch {return {};}
  }
  function cleTarifs(){
    return serveur==="Par défaut" ? "metier-prix-v1" : "metier-prix-v1/"+serveur;
  }
  function chargerPrix(){
    prix=lireTable(cleTarifs());stock=lireTable("metier-stock/"+serveur);
    dates=lireTable("metier-dates/"+serveur);
  }
  chargerPrix();

  function achats(r) {
    const details=el("details","courses");
    const liste=el("ul","metier-ingredients");
    let montant=0, incomplet=!r.ingredients.length;
    const lignes=[];
    for(const i of r.ingredients){
      const manque=Math.max(0,i.quantite*lot-(stock[i.id]||0));
      if(!manque)continue;
      const connu=Number.isSafeInteger(prix[i.id]) && prix[i.id]>=0;
      if(connu)montant+=manque*prix[i.id];else incomplet=true;
      const texte=manque+" × "+i.nom+(connu?"":" • prix manquant");
      lignes.push(texte);liste.append(el("li","",texte));
    }
    const total=cout(r);
    const fmt=n=>Number.isSafeInteger(n)?n.toLocaleString("fr-FR")+" kamas":"inconnu";
    details.append(el("summary","","Pour "+lot+" • à dépenser "+(incomplet?"à compléter":fmt(montant))),
      el("p","note","Valeur totale avant stock • "+fmt(total===null?null:total*lot)));
    if(lignes.length){
      const copie=el("button","bouton-texte","Copier les courses");
      copie.addEventListener("click",async()=>{
        try{await invoke("copier",{texte:[r.nom+" × "+lot,...lignes].join("\n")});copie.textContent="Liste copiée";}
        catch{copie.textContent="Copie impossible";}
      });
      details.append(liste,copie);
    }else if(r.ingredients.length)details.append(el("p","note","Stock suffisant"));
    return details;
  }

  function cout(r) {
    if (!r.ingredients.length) return null;
    let total = 0;
    for (const i of r.ingredients) {
      const p = prix[i.id];
      if (!Number.isSafeInteger(p) || p < 0 || !Number.isSafeInteger(i.quantite) || i.quantite <= 0) return null;
      total += p * i.quantite;
    }
    return Number.isSafeInteger(total) ? total : null;
  }
  const montant = r => cout(r) === null ? "Prix incomplet" : cout(r).toLocaleString("fr-FR") + " kamas";
  function meilleures(recettes, n) {
    return recettes.filter(r => r.niveau === n).sort((a,b) =>
      (cout(a) ?? Infinity) - (cout(b) ?? Infinity) || a.nom.localeCompare(b.nom,"fr"));
  }

  function carteRecette(r, principale) {
    const c = el("div", "metier-recette" + (principale ? " principale" : ""));
    const t = el("div", "metier-recette-tete");
    const nom = el("button", "metier-nom", r.nom);
    nom.title = "Copier le nom (pour la recherche de l'atelier ou de l'HDV)";
    nom.addEventListener("click", async () => { try { await invoke("copier", { texte: r.nom }); } catch (_) {} });
    t.append(nom, el("span", "note", "niv. " + r.niveau));
    c.append(t, el("strong", "", montant(r)));
    const ul = el("ul", "metier-ingredients");
    for (const i of r.ingredients) {
      const li = el("li");
      li.append(el("b", "", i.quantite + " ×"), " " + i.nom);
      ul.append(li);
    }
    c.append(ul,achats(r));
    return c;
  }

  function dessiner(d, lvl) {
    zone.replaceChildren();
    const recettes = d.recettes;
    const paliers = [...new Set(recettes.map((r) => r.niveau))].sort((a, b) => a - b);
    const recolte = d.recoltes.filter((r) => r.niveau <= lvl).pop();
    const prochaineRecolte = d.recoltes.find((r) => r.niveau > lvl);
    if (!paliers.length && !d.recoltes.length) { zone.append(el("p", "note", "Ce métier n'a ni recette ni ressource dans les données du jeu.")); return; }

    const maintenant = el("div", "metier-maintenant");
    maintenant.append(el("div", "metier-titre", "🧭 À faire maintenant (niveau " + lvl + ")"));
    const palier = paliers.filter((n) => n <= lvl).pop();
    const suivant = paliers.find((n) => n > lvl);
    if (palier) {
      const opts = meilleures(recettes, palier);
      maintenant.append(el("p", "metier-phrase", "Fabrique en série la recette de niveau " + palier + (suivant ? ", jusqu'au niveau " + suivant + " (une recette plus haute se débloque)." : ", jusqu'au niveau 200.")));
      const grille = el("div", "metier-grille");
      opts.forEach((r, i) => grille.append(carteRecette(r, i === 0 && cout(r) !== null)));
      const tarifs = el("details");
      const options=el("form","budget-metier");
      const profil=el("input");
      profil.value=serveur;profil.maxLength=50;profil.setAttribute("aria-label","Serveur");
      const serveurs=el("datalist");serveurs.id="serveurs-metiers";
      const noms=new Set(["Par défaut",serveur,...Object.keys(localStorage).filter(k=>k.startsWith("metier-prix-v1/")).map(k=>k.slice("metier-prix-v1/".length))]);
      for(const nom of noms)serveurs.append(new Option(nom,nom));
      profil.setAttribute("list",serveurs.id);
      const changer=el("button","bouton-texte","Charger ce serveur");
      changer.type="submit";
      options.addEventListener("submit",event=>{
        event.preventDefault();
        serveur=profil.value.trim()||"Par défaut";
        localStorage.setItem("metier-serveur",serveur);
        chargerPrix();dessiner(d,lvl);
      });
      const taille=el("select");taille.setAttribute("aria-label","Nombre de fabrications");
      for(const n of [1,10,100])taille.append(new Option("Lot de "+n,String(n)));
      taille.value=String(lot);
      taille.addEventListener("change",()=>{lot=Number(taille.value);localStorage.setItem("metier-lot",String(lot));dessiner(d,lvl);});
      options.append(profil,serveurs,changer,taille);
      maintenant.append(options);
      tarifs.append(el("summary", "", serveur+" • prix unitaires et stock"),el("p","note","Prix en kamas. Laisse vide si inconnu. Enregistre avant de changer de serveur ou de lot."));
      const form = el("form");
      const champs = new Map();
      for (const i of opts.flatMap(r => r.ingredients)) {
        if (champs.has(i.id)) continue;
        const label = el("div","tarif-metier",i.nom+(dates[i.id]?" · "+new Date(dates[i.id]).toLocaleDateString("fr-FR"):""));
        const input = el("input");
        Object.assign(input,{type:"number",min:"0",step:"1",max:"9007199254740991",value:prix[i.id] ?? "",placeholder:"Inconnu"});
        input.setAttribute("aria-label",i.nom+" • prix unitaire");
        input.placeholder="Prix en K";
        const reserve=el("input");
        Object.assign(reserve,{type:"number",min:"0",step:"1",max:"9007199254740991",value:stock[i.id]??"",placeholder:"Stock"});
        reserve.setAttribute("aria-label",i.nom+" • stock");
        champs.set(i.id,{input,reserve});label.append(input,reserve);form.append(label);
      }
      form.append(el("button","bouton-texte","Enregistrer et comparer"));
      form.addEventListener("submit", e => {
        e.preventDefault();
        for (const [id,{input,reserve}] of champs) {
          if(reserve.value==="")delete stock[id];else stock[id]=reserve.valueAsNumber;
          if(input.value==="")delete dates[id];else if(prix[id]!==input.valueAsNumber||!dates[id])dates[id]=Date.now();
          if (input.value === "") delete prix[id]; else prix[id] = input.valueAsNumber;
        }
        localStorage.setItem(cleTarifs(),JSON.stringify(prix));
        localStorage.setItem("metier-stock/"+serveur,JSON.stringify(stock));
        localStorage.setItem("metier-dates/"+serveur,JSON.stringify(dates));
        dessiner(d,lvl);
      });
      tarifs.append(form); maintenant.append(tarifs);
      maintenant.append(grille);
      if (opts.length > 1) maintenant.append(el("p", "note", "Coût par fabrication, du moins cher au plus cher parmi les prix complets. Les recettes sans prix complet suivent par ordre alphabétique."));
    }
    if (recolte) {
      const p = el("p", "metier-phrase");
      p.append("🌾 Récolte : ", el("strong", "", recolte.nom), " (débloquée au niveau " + recolte.niveau + ")");
      if (prochaineRecolte) p.append(el("span", "note", " · prochaine : " + prochaineRecolte.nom + " au niveau " + prochaineRecolte.niveau));
      maintenant.append(p);
    }
    zone.append(maintenant);

    // Le parcours complet, de 1 à 200 : un palier par niveau de recette.
    if (paliers.length) {
      const parcours = el("details", "metier-parcours");
      parcours.append(el("summary", "", "Le parcours complet 1 → 200 (" + paliers.length + " paliers)"));
      const liste = el("ol");
      paliers.forEach((n, i) => {
        const r = meilleures(recettes, n)[0];
        const fin = paliers[i + 1] ? paliers[i + 1] - 1 : 200;
        const li = el("li", n === palier ? "courant" : n < (palier || 0) ? "passe" : "");
        li.append(el("span", "metier-plage", n + (fin > n ? "–" + fin : "")), el("span", "metier-quoi", r.nom + " · " + montant(r)), el("span", "note", r.ingredients.map((x) => x.quantite + " " + x.nom).join(", ")));
        liste.append(li);
      });
      parcours.append(liste);
      zone.append(parcours);
    }
    if (d.recoltes.length) {
      const rec = el("details", "metier-parcours");
      rec.append(el("summary", "", "Les ressources à récolter (" + d.recoltes.length + ")"));
      const liste = el("ol");
      for (const r of d.recoltes) {
        const li = el("li", recolte && r.id === recolte.id ? "courant" : r.niveau <= lvl ? "passe" : "");
        li.append(el("span", "metier-plage", "niv. " + r.niveau), el("span", "metier-quoi", r.nom));
        liste.append(li);
      }
      rec.append(liste);
      zone.append(rec);
    }
    const conseils = el("ul", "metier-conseils");
    for (const t of [
      "Fais toujours la recette du plus haut niveau que ton métier permet : les recettes plus basses rapportent beaucoup moins d'XP.",
      "Garde tes séries pour les jours de l'Almanax qui donnent +50 % d'XP de métier.",
      "Les ressources : récolte-les toi-même ou achète-les à l'HDV ; copie le nom d'une recette (clic) pour la retrouver vite.",
    ]) conseils.append(el("li", "", t));
    zone.append(conseils, el("p", "note source", "Recettes et ressources : DofusDB (LPNC-IA 1.0). Conseils recoupés sur JeuxOnline et Gamosaurus."));
  }

  async function afficher() {
    const e = etat();
    const id = Number(choix.value) || 0;
    if (!id) { zone.replaceChildren(el("p", "note", "Choisis un métier.")); return; }
    const lvl = Math.min(200, Math.max(1, Number(niveau.value) || 1));
    e.metier = id; e.niveaux[id] = lvl; sauver(e);
    if (!details[id]) {
      zone.replaceChildren(el("p", "note", "Chargement des recettes du métier…"));
      try { details[id] = await invoke("metier_detail", { id }); }
      catch (err) { zone.replaceChildren(el("p", "note", "Recettes indisponibles : " + err)); return; }
      if (Number(choix.value) !== id) return;
    }
    dessiner(details[id], lvl);
  }

  async function demarrer() {
    let liste = [];
    try { liste = await invoke("metiers_liste"); } catch (err) { zone.replaceChildren(el("p", "note", "Métiers indisponibles : " + err)); return; }
    const e = etat();
    choix.replaceChildren(el("option", "", "— Métier —"));
    choix.firstChild.value = "";
    for (const m of liste) { const o = el("option", "", m.nom); o.value = m.id; choix.append(o); }
    if (e.metier) { choix.value = String(e.metier); niveau.value = e.niveaux[e.metier] || 1; }
    afficher();
  }
  choix.addEventListener("change", () => { const e = etat(); niveau.value = e.niveaux[Number(choix.value)] || 1; afficher(); });
  let minuteur = 0;
  niveau.addEventListener("input", () => { clearTimeout(minuteur); minuteur = setTimeout(afficher, 250); });
  demarrer();
  window.__metiers = { afficher };
})();
