// Guide de montée des métiers 1 → 200 (0.60, demande de Kevin).
// Données du jeu (DofusDB) : recettes et leur niveau, ressources à récolter et leur niveau de
// déblocage. Conseil recoupé (JeuxOnline + Gamosaurus) : la recette du plus haut niveau que ton
// métier permet rapporte le plus d'XP, les recettes plus basses beaucoup moins.
(() => {
  const invoke = (c, a) => window.__TAURI__.core.invoke(c, a);
  const $ = (id) => document.getElementById(id);
  if (!$("section-metiers")) return;
  const CLE = "metiers";
  // Activités permanentes. Les deux éditions Temporis gardent leurs niveaux en mémoire.
  const specialites={
    44:"épées, dagues, haches et marteaux",48:"arcs, bâtons et baguettes",
    62:"bottes et ceintures",63:"anneaux et amulettes",64:"coiffes, capes et sacs",74:"boucliers"
  };
  function specialite(id,lvl){
    const fiche=el("div","metier-maintenant atelier-fm");
    fiche.append(el("strong","",choix.selectedOptions[0].textContent+" · niveau "+lvl),
      el("p","metier-phrase","Équipements • "+specialites[id]),
      el("p","note","Cette spécialité progresse en modifiant les effets des équipements avec des runes. Elle n’a pas de liste de recettes à fabriquer."),
      el("p","","Choisis un équipement de ta spécialité, reporte ses jets et fixe les caractéristiques visées. Le simulateur permet de tester les runes sans consommer d’objet en jeu."));
    const ouvrir=el("button","principal","Choisir un équipement en forgemagie");
    ouvrir.onclick=()=>{window.ouvrirRubrique("section-forgemagie");$("fm-recherche").focus()};
    fiche.append(ouvrir);zone.replaceChildren(fiche);
  }
  function reessayer(message){
    const bouton=el("button","bouton-texte","Réessayer");
    bouton.onclick=afficher;
    zone.replaceChildren(el("p","note",message),bouton);
  }
  const choix = $("metier-choix");
  const niveau = $("metier-niveau");
  const zone = $("metier-guide");
  const details = {};
  const estimations=new Map();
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
      const texte=manque+" × "+i.nom;
      lignes.push(texte);liste.append(el("li","",texte));
    }
    const total=cout(r);
    const fmt=n=>Number.isSafeInteger(n)?n.toLocaleString("fr-FR")+" kamas":"inconnu";
    details.append(el("summary","","Courses pour "+lot+(incomplet?"": " • à dépenser "+fmt(montant))),
      total===null?"":el("p","note","Valeur totale avant stock • "+fmt(total*lot)));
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
    panierCommun.image(nom,r.id);
    t.append(nom, el("span", "note", "niv. " + r.niveau));
    c.append(t);if(cout(r)!==null)c.append(el("strong", "", montant(r)+" / fabrication"));
    const ul = el("ul", "metier-ingredients");
    for (const i of r.ingredients) {
      const li = el("li");
      li.append(el("b", "", i.quantite*lot + " ×"), " " + i.nom);
      panierCommun.image(li,i.id);
      ul.append(li);
    }
    c.append(ul,achats(r));
    if(r.ingredients.length)c.append(panierCommun.action(r.ingredients,lot));
    const marge=el("details","atelier-marge");
    const vente=el("input");
    Object.assign(vente,{type:"number",min:"0",step:"1",placeholder:"Vente / unité en K"});
    vente.setAttribute("aria-label","Prix de vente unitaire de "+r.nom);
    const resultat=el("output","note");
    const cle=serveur+"/"+r.id;
    vente.value=estimations.get(cle)||"";
    vente.oninput=()=>{
      estimations.set(cle,vente.value);
      const base=cout(r), net=(vente.valueAsNumber-base)*lot;
      resultat.textContent=base===null?"Renseigne tous les prix des ingrédients.":!vente.value?"Seuil hors taxes • "+montant(r):!vente.validity.valid||!Number.isSafeInteger(net)?"Prix à vérifier":(net>=0?"Marge brute":"Perte")+" sur "+lot+" • "+Math.abs(net).toLocaleString("fr-FR")+" kamas hors taxes";
    };
    vente.oninput();
    marge.append(el("summary","","Simuler une vente"),vente,resultat);
    if(cout(r)!==null)c.append(marge);
    return c;
  }

  let palierChoisi, requete="", tri="stock", dernierGuide="";
  const normaliser=t=>t.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  function disponible(r){
    if(!r.ingredients.length)return null;
    return Math.min(...r.ingredients.map(i=>Math.floor((stock[i.id]||0)/i.quantite)));
  }
  function budget(r){
    if(!r.ingredients.length)return Infinity;
    let n=0;
    for(const i of r.ingredients){
      const manque=Math.max(0,i.quantite*lot-(stock[i.id]||0));
      if(manque && !Number.isSafeInteger(prix[i.id]))return Infinity;
      if(manque)n+=manque*prix[i.id];
    }
    return Number.isSafeInteger(n)?n:Infinity;
  }
  // Panier temporaire par métier et profil. Aucun prélèvement sur le stock.
  const paniers = new Map();
  // Index inversé limité au métier chargé. Aucun appel réseau supplémentaire.
  function catalogue(d,lvl){
    const panel=el("details","atlas-metier");
    panel.append(el("summary","","Encyclopédie • Recettes et ressources"));
    panel.addEventListener("toggle",()=>{
      if(!panel.open || panel.querySelector("input"))return;
      const resources=new Map();
      function resource(i){
        if(!resources.has(i.id))resources.set(i.id,{nom:i.nom,id:i.id,uses:[]});
        return resources.get(i.id);
      }
      for(const h of d.recoltes)resource(h).niveau=h.niveau;
      for(const r of d.recettes)for(const i of r.ingredients)resource(i).uses.push({r,q:i.quantite});
      const items=[...resources.values()].sort((a,b)=>a.nom.localeCompare(b.nom,"fr"));
      const crafts=[...d.recettes].sort((a,b)=>a.niveau-b.niveau||a.nom.localeCompare(b.nom,"fr"));
      const tools=el("div","atlas-tools"), search=el("input"), list=el("div","atlas-list"),card=el("article","atlas-card");
      const count=el("small"), grid=el("div","atlas-grid");
      count.setAttribute("role","status");
      search.type="search";search.placeholder="Chercher par nom…";search.setAttribute("aria-label","Recherche dans ce métier");
      function button(label,fn){
        const b=el("button","",label);b.type="button";b.onclick=fn;return b;
      }
      let recipes=!!crafts.length;
      const tabR=button("Recettes",()=>switchTo(true)),tabI=button("Ressources",()=>switchTo(false));
      tools.append(tabR,tabI,search);
      grid.append(list,card);
      panel.append(tools,count,grid,el("small","note","Métier sélectionné uniquement • Stock enregistré · Lot de "+lot+" • DofusDB"));
      function switchTo(mode){
        recipes=mode;search.value="";render();
      }
      function show(x,recipe,focus){
        card.replaceChildren(el("strong","",x.nom));
        panierCommun.image(card.firstChild,x.id);
        for(const b of list.children)b.setAttribute("aria-pressed",String(b.item===x));
        if(recipe){
          card.append(el("small","","Niv. "+x.niveau+(x.niveau>lvl?" · À débloquer":" · Accessible")),el("b","","Ingrédients pour "+lot));
          if(x.ingredients.length)card.append(panierCommun.action(x.ingredients,lot));
          if(!x.ingredients.length)card.append("Ingrédients non renseignés.");
          for(const i of x.ingredients){
            const n=i.quantite*lot,missing=Math.max(0,n-(stock[i.id]||0));
            const ingredient=button(n+" × "+i.nom+" · "+(missing?"Manque "+missing:"En stock"),()=>show(resources.get(i.id),false,true));
            panierCommun.image(ingredient,i.id);card.append(ingredient);
          }
        }else{
          card.append(panierCommun.action([{id:x.id,nom:x.nom,quantite:1}]));
          card.append(el("small","",(x.niveau?"Récolte niv. "+x.niveau+" · ":"")+"Stock enregistré · "+(stock[x.id]||0)),el("b","","Recettes associées ("+x.uses.length+")"));
          if(!x.uses.length)card.append("Aucune utilisation répertoriée pour ce métier.");
          for(const {r,q} of x.uses.slice().sort((a,b)=>a.r.niveau-b.r.niveau)){
            const craft=button("Niv. "+r.niveau+" · "+r.nom+" · "+q+" par unité",()=>show(r,true,true));
            panierCommun.image(craft,r.id);card.append(craft);
          }
        }
        card.scrollTop=0;
        if(focus){card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:"nearest"})}
      }
      function render(){
        tabR.setAttribute("aria-pressed",String(recipes));tabI.setAttribute("aria-pressed",String(!recipes));
        const term=normaliser(search.value.trim());
        const results=(recipes?crafts:items).filter(x=>normaliser(x.nom).includes(term));
        count.textContent=results.length+" résultat"+(results.length===1?"":"s")+" · Tous niveaux";
        list.replaceChildren();list.scrollTop=0;
        const mode=recipes;
        let pos=0;
        function more(){
          const next=results.slice(pos,pos+40);
          for(const x of next){
            const b=button(mode?"Niv. "+x.niveau+" · "+x.nom:x.nom,()=>show(x,mode,true));
            panierCommun.image(b,x.id);
            b.item=x;list.append(b);
          }
          pos+=next.length;
          if(pos<results.length)list.append(button("Afficher la suite",e=>{e.currentTarget.remove();more()}));
        }
        more();
        if(results.length)show(results[0],mode,false);
        else card.replaceChildren("Aucun résultat dans ce métier.");
      }
      search.oninput=render;render();
    });
    return panel;
  }

  function dessiner(d, lvl) {
    const cle=choix.value+"/"+lvl;
    if(dernierGuide!==cle){dernierGuide=cle;palierChoisi=null;requete="";}
    zone.replaceChildren();
    const recettes = d.recettes;
    const paliers = [...new Set(recettes.map((r) => r.niveau))].sort((a, b) => a - b);
    const recolte = d.recoltes.filter((r) => r.niveau <= lvl).pop();
    const prochaineRecolte = d.recoltes.find((r) => r.niveau > lvl);
    if (!paliers.length && !d.recoltes.length) { delete details[d.id];reessayer("DofusDB n’a fourni aucune donnée pour ce métier."); return; }

    const maintenant = el("div", "metier-maintenant");

    const actuel = paliers.filter((n) => n <= lvl).pop();
    const palier = palierChoisi || actuel;
    const suivant = paliers.find((n) => n > lvl);
    const tableau=el("div","atelier-bilan");
    for(const [titre,valeur] of [["Progression",lvl+" / 200"],["Recettes accessibles",recettes.filter(r=>r.niveau<=lvl).length],["Prochain palier",suivant?"Niv. "+suivant:"Aucun"]]){
      const caseBilan=el("div");
      caseBilan.append(el("small","",titre),el("strong","",String(valeur)));
      tableau.append(caseBilan);
    }
    const jauge=el("progress");jauge.max=200;jauge.value=lvl;jauge.setAttribute("aria-label","Niveau du métier");
    maintenant.append(tableau,jauge,catalogue(d,lvl));
    if (palier) {
      const opts = meilleures(recettes, palier);
      if(palier!==actuel || lvl===200) maintenant.append(el("p","metier-phrase",palier>lvl?"Aperçu • niveau "+palier+" requis":lvl===200?"Niveau maximal atteint":"Consultation du palier "+palier));
      else maintenant.append(el("p", "metier-phrase", "Fabrique en série la recette de niveau " + palier + (suivant ? ", jusqu'au niveau " + suivant + " (une recette plus haute se débloque)." : ", jusqu'au niveau 200.")));
      const grille = el("div", "metier-grille");
      const barre=el("div","atelier-filtre");
      const recherche=el("input");recherche.type="search";recherche.placeholder="Recette ou ingrédient…";recherche.value=requete;
      recherche.setAttribute("aria-label","Rechercher dans tous les paliers");
      const select=el("select");select.setAttribute("aria-label","Palier à comparer");
      const ordre=el("select");ordre.setAttribute("aria-label","Classement des recettes");
      ordre.append(new Option("Coût unitaire","cout"),new Option("Achats du lot","budget"),new Option("Stock disponible","stock"));
      const avecPrix=opts.some(r=>cout(r)!==null);
      if(!avecPrix){ordre.hidden=true;tri="stock"}
      ordre.value=tri;
      const info=el("div","note");info.setAttribute("role","status");
      const correspond=r=>normaliser([r.nom,...r.ingredients.map(i=>i.nom)].join(" ")).includes(normaliser(requete.trim()));
      const key = JSON.stringify([serveur, choix.value]);
      if (!paniers.has(key)) paniers.set(key, new Map());
      const basket = paniers.get(key);
      const box = el("section","atelier-panier");
      function renderBasket(){
        box.replaceChildren();
        box.hidden = !basket.size;
        if(!basket.size) return;
        const needs = new Map(), lines = [];
        box.append(el("strong","","Panier du métier · "+serveur),
          el("p","note","Panier temporaire. Le stock enregistré est déduit une seule fois pour toutes les recettes."));
        for(const [id,{r,n}] of basket){
          const row = el("div","panier-ligne");
          const remove = el("button","bouton-texte","Retirer");
          remove.setAttribute("aria-label","Retirer "+r.nom);
          remove.onclick=()=>{basket.delete(id);renderBasket()};
          row.append(el("span","",n+" × "+r.nom),remove);
          box.append(row);
          for(const ing of r.ingredients){
            const item = needs.get(ing.id) || {nom:ing.nom,total:0};
            item.total += ing.quantite*n;
            needs.set(ing.id,item);
          }
        }
        box.append(panierCommun.action([...needs].map(([id,i])=>({id,nom:i.nom,quantite:i.total})),1,document.documentElement.lang==="en"?"Add batch to shared basket":"Ajouter le lot au panier commun"));
        let cost=0, unknown=0;
        for(const [id,item] of needs){
          const missing=Math.max(0,item.total-(stock[id]||0));
          if(!missing)continue;
          lines.push(missing+" × "+item.nom);
          if(Number.isSafeInteger(prix[id]) && prix[id]>=0)cost+=missing*prix[id];
          else unknown++;
        }
        if(!lines.length){box.append(el("p","","Stock suffisant pour le panier."));return}
        box.append(el("p","",unknown ? "Budget incomplet · "+unknown+" prix manquant(s)" :
          Number.isSafeInteger(cost) ? "À acheter · "+cost.toLocaleString("fr-FR")+" kamas" : "Montant trop élevé"));
        const list=el("ul","metier-ingredients");
        for(const line of lines)list.append(el("li","",line));
        const copy=el("button","bouton-texte","Copier les achats groupés");
        copy.onclick=async()=>{
          try{await invoke("copier",{texte:lines.join("\n")});copy.textContent="Liste copiée"}
          catch{copy.textContent="Copie impossible"}
        };
        box.append(list,copy);
      }
      renderBasket();
      function filtrer(){
        const niveaux=new Set(recettes.filter(correspond).map(r=>r.niveau));
        select.replaceChildren();
        for(const n of paliers)if(niveaux.has(n))select.append(new Option("Niv. "+n+(n===actuel?" • actuel":n>lvl?" • verrouillé":""),String(n)));
        select.value=String(palier);
        select.disabled=!niveaux.size;
        const visibles=opts.filter(correspond);
        if(tri==="budget")visibles.sort((a,b)=>budget(a)-budget(b));
        if(tri==="stock")visibles.sort((a,b)=>(disponible(b)??-1)-(disponible(a)??-1));
        grille.replaceChildren();
        for(const [i,r] of visibles.entries()){
          const carte=carteRecette(r,i===0 && cout(r)!==null);
          const nb=disponible(r);
          if(nb!==null && r.ingredients.some(i=>stock[i.id]>0))carte.prepend(el("span","atelier-stock",nb>=lot?"Lot couvert":"Stock pour "+nb+" / "+lot));
          if(r.ingredients.length){
            const add=el("button","bouton-texte panier-ajout","Ajouter au panier × "+lot);
            add.onclick=()=>{
              const n=(basket.get(r.id)?.n||0)+lot;
              if(!Number.isSafeInteger(n)||n>99999){info.textContent="Maximum de 99 999 fabrications par recette.";return}
              basket.set(r.id,{r,n});renderBasket();
              info.textContent=r.nom+" · "+n+" dans le panier";
            };
            carte.append(add);
          }
          grille.append(carte);
        }
        info.textContent=!niveaux.size?"Aucune recette ni ressource correspondante.":visibles.length+(visibles.length===1?" recette":" recettes")+" au niveau "+palier+" · "+niveaux.size+(niveaux.size===1?" palier":" paliers")+(!visibles.length?" • Choisis un palier dans la liste.":"");
        if(!visibles.length && niveaux.size)select.prepend(new Option("Choisir un niveau…","",true,true));
      }
      recherche.oninput=()=>{requete=recherche.value;filtrer()};
      select.onchange=()=>{if(select.value){palierChoisi=+select.value;dessiner(d,lvl)}};
      ordre.onchange=()=>{tri=ordre.value;filtrer()};
      const retour=el("button","bouton-texte","Mon niveau");
      retour.onclick=()=>{requete="";palierChoisi=null;dessiner(d,lvl)};
      barre.append(recherche,select,ordre,retour);maintenant.append(barre,info);filtrer();
      const tarifs = el("details");
      const options=el("form","budget-metier");
      const profil=el("input");
      profil.value=serveur;profil.maxLength=50;profil.setAttribute("aria-label","Nom du profil local");
      const serveurs=el("datalist");serveurs.id="serveurs-metiers";
      const noms=new Set(["Par défaut",serveur,...Object.keys(localStorage).filter(k=>k.startsWith("metier-prix-v1/")).map(k=>k.slice("metier-prix-v1/".length))]);
      for(const nom of noms)serveurs.append(new Option(nom,nom));
      profil.setAttribute("list",serveurs.id);
      const changer=el("button","bouton-texte","Ouvrir le profil");
      changer.type="submit";
      options.addEventListener("submit",event=>{
        event.preventDefault();
        serveur=profil.value.trim()||"Par défaut";
        localStorage.setItem("metier-serveur",serveur);panierCommun.badge();
        chargerPrix();dessiner(d,lvl);
      });
      const taille=el("select");taille.setAttribute("aria-label","Nombre de fabrications");
      for(const n of [1,10,100])taille.append(new Option("Lot de "+n,String(n)));
      taille.value=String(lot);
      taille.addEventListener("change",()=>{lot=Number(taille.value);localStorage.setItem("metier-lot",String(lot));dessiner(d,lvl);});
      options.append(taille);
      const ligneLot=el("div","atelier-lot");
      ligneLot.append(el("strong","","Quantités à prévoir"),options);
      maintenant.append(ligneLot);
      tarifs.append(el("summary", "", "Stock et prix manuels • "+serveur),el("p","note","Facultatif. Indique ton stock pour déduire ce que tu possèdes déjà. Les prix sont saisis à la main, sans connexion à l’HDV. Laisse les prix inconnus vides."));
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
      let modifie=false;
      form.oninput=()=>{modifie=true};
      function quitter(){return !modifie || confirm("Quitter ce palier sans enregistrer les prix et le stock ?")}
      select.addEventListener("change",e=>{if(!quitter()){e.stopImmediatePropagation();select.value=String(palier)}},true);
      retour.addEventListener("click",e=>{if(!quitter())e.stopImmediatePropagation()},true);
      taille.addEventListener("change",e=>{if(!quitter()){e.stopImmediatePropagation();taille.value=String(lot)}},true);
      options.addEventListener("submit",e=>{if(!quitter()){e.preventDefault();e.stopImmediatePropagation()}},true);
      const profils=el("details");
      profils.append(el("summary","","Changer de profil local"),el("p","note","Chaque profil sépare tes stocks et tes prix sur ce PC. Saisis un nouveau nom pour commencer une autre liste."));
      const profilForm=el("form","budget-metier");
      profilForm.append(profil,serveurs,changer);
      profilForm.onsubmit=e=>{e.preventDefault();options.requestSubmit()};
      profils.append(profilForm);
      tarifs.append(form,profils); maintenant.append(tarifs);
      maintenant.append(box,grille);
      if(avecPrix)maintenant.append(el("p","note","Le coût unitaire inclut les ingrédients en stock. Les achats du lot déduisent ton stock. Chaque recette est évaluée séparément."));
    }
    if (recolte) {
      const p = el("p", "metier-recolte");
      p.append("🌾 Récolte : ", el("strong", "", recolte.nom), " (débloquée au niveau " + recolte.niveau + ")");
      if (prochaineRecolte) p.append(el("span", "note", " · prochaine : " + prochaineRecolte.nom + " au niveau " + prochaineRecolte.niveau));
      maintenant.prepend(p);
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
        li.append(el("span", "metier-plage", n + (fin > n ? "–" + fin : "")), el("span", "metier-quoi", r.nom + (cout(r)===null?"":" · "+montant(r))), el("span", "note", r.ingredients.map((x) => x.quantite + " " + x.nom).join(", ")));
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
        panierCommun.image(li.querySelector(".metier-quoi"),r.id);
        liste.append(li);
      }
      rec.append(liste);
      zone.append(rec);
    }
    const conseils = el("ul", "metier-conseils");
    for (const t of [
      "Compare les ingrédients de ton palier avec ce que tu as déjà en banque.",
      "Choisis un lot pour calculer les quantités. Ouvre les courses pour copier ce qui manque.",
      "Clique sur une recette pour copier son nom.",
    ]) conseils.append(el("li", "", t));
    zone.append(conseils, el("p", "note source", "Recettes et ressources : DofusDB (LPNC-IA 1.0)."));
  }

  let revision=0;
  async function afficher() {
    const version=++revision;
    const e = etat();
    const id = Number(choix.value) || 0;
    if (!id) {
      zone.replaceChildren();
      for(const groupe of choix.querySelectorAll("optgroup")){
        const grille=el("div","atelier-choix");
        for(const o of groupe.children){
          const b=el("button","",o.textContent);
          b.append(el("small","",e.niveaux[o.value]?"Niv. "+e.niveaux[o.value]:"Découvrir"));
          b.onclick=()=>{choix.value=o.value;choix.dispatchEvent(new Event("change"))};
          grille.append(b);
        }
        zone.append(el("h3","",groupe.label),grille);
      }
      return;
    }
    const lvl = Math.min(200, Math.max(1, Math.floor(Number(niveau.value)) || 1));
    e.metier = id; e.niveaux[id] = lvl; sauver(e);
    if (specialites[id]) {specialite(id,lvl);return;}
    if (!details[id]) {
      zone.replaceChildren(el("p", "note", "Chargement des recettes du métier…"));
      try { details[id] = gameText.profession(await invoke("metier_detail", { id })); }
      catch (err) { if(version!==revision)return; reessayer("Chargement impossible • "+err); return; }
      if (version!==revision || Number(choix.value) !== id) return;
    }
    dessiner(details[id], lvl);
  }

  async function demarrer() {
    let liste = [];
    try { liste = await invoke("metiers_liste"); } catch (err) { const b=el("button","bouton-texte","Réessayer");b.onclick=demarrer;zone.replaceChildren(el("p","note","Métiers indisponibles • "+err),b);return; }
    const e = etat();
    choix.replaceChildren(el("option", "", "— Métier —"));
    choix.firstChild.value = "";
    const groupes=[["Récolte et transformation",[2,24,26,28,36,41]],["Fabrication et élevage",null],["Forgemagie",Object.keys(specialites).map(Number)]];
    for(const [titre,ids] of groupes){
      const groupe=el("optgroup");groupe.label=titre;
      for(const m of liste){
        if([75,78].includes(m.id))continue;
        if(ids?!ids.includes(m.id):groupes.some(([,g])=>g?.includes(m.id)))continue;
        groupe.append(new Option(gameText.en?(window.KOMPAGNON_EN?.[m.nom]||m.nom):m.nom,String(m.id)));
      }
      if(groupe.children.length)choix.append(groupe);
    }
    if (e.metier && ![75,78].includes(e.metier)) { choix.value = String(e.metier); niveau.value = e.niveaux[e.metier] || 1; }
    afficher();
  }
  choix.addEventListener("change", () => { const e = etat(); niveau.value = e.niveaux[Number(choix.value)] || 1; afficher(); });
  let minuteur = 0;
  niveau.addEventListener("input", () => { clearTimeout(minuteur); minuteur = setTimeout(afficher, 250); });
  demarrer();
  window.__metiers = { afficher };
})();
