// Calculateurs (feuille de route 0.59+, onglet Outils).
// 1) Coût d'un craft : recette du jeu (DofusDB) × prix mis par le joueur (localStorage
//    « prix-hdv », par id d'objet, réutilisés d'un calcul à l'autre). Rien n'est lu dans le jeu.
// 2) Dégâts après résistances : (dégâts − résistance fixe) × (1 − résistance %), plafond 50 %
//    pour un joueur.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-calculateurs")) return;
  const invoke = window.__TAURI__.core.invoke;
  const CLE_PRIX = "prix-hdv";
  const kamas = (n) => Math.round(n).toLocaleString("fr-FR") + " k";

  function prix() { try { return JSON.parse(localStorage.getItem(CLE_PRIX) || "{}"); } catch (_) { return {}; } }
  function sauverPrix(id, v) {
    const p = prix();
    if (v > 0) p[id] = v; else delete p[id];
    try { localStorage.setItem(CLE_PRIX, JSON.stringify(p)); } catch (_) {}
  }

  // ---------- Coût d'un craft ----------
  const champ = $("calc-objet");
  const nombre = $("calc-nombre");
  const resultats = $("calc-resultats");
  const zone = $("calc-recette");
  let objet = null;
  let minuteur = null;
  let demande = 0;

  champ.addEventListener("input", () => {
    const n=++demande;
    clearTimeout(minuteur);
    resultats.replaceChildren();
    const t = champ.value.trim();
    if (t.length < 3) { resultats.innerHTML = ""; return; }
    minuteur = setTimeout(async () => {

      let liste = [];
      try { liste = await invoke("recherche_objets", { texte: t }); } catch (_) {}
      if (n !== demande) return;
      resultats.innerHTML = "";
      if (!liste.length) { resultats.append(Object.assign(document.createElement("li"), { className: "aide", textContent: "Aucun objet trouvé." })); return; }
      for (const r of liste) {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.className = "lien";
        b.textContent = r.nom + " (" + r.detail.split(" · ")[0] + ")";
        panierCommun.image(b,r.id);
        b.addEventListener("click", () => choisir(r.id));
        li.append(b);
        resultats.append(li);
      }
    }, 300);
  });
  nombre.addEventListener("input", afficher);

  async function choisir(id) {
    const revision=++demande;
    resultats.innerHTML = "";
    let d = null;
    try { d = (await invoke("details_objets", { ids: [id] }))[0]; } catch (_) {}
    if(revision!==demande)return;
    objet = d;
    if (d) champ.value = d.nom;
    afficher();
  }

  function champPrix(id, nom) {
    const i = document.createElement("input");
    i.type = "number";
    i.min = "0";
    i.className = "calc-prix";
    i.placeholder = "prix/u";
    i.setAttribute("aria-label","Prix unitaire de "+nom);
    i.title = "Prix à l'unité de « " + nom + " » sur ton serveur";
    i.dataset.id = id;
    const v = prix()[id];
    if (v) i.value = v;
    i.addEventListener("input", () => { sauverPrix(id, Number(i.value) || 0); totaux(); });
    return i;
  }

  function afficher() {
    zone.innerHTML = "";
    if (!objet) { zone.hidden = true; return; }
    zone.hidden = false;
    const r = objet.recette;
    if (!r || !(r.ingredients || []).length) {
      zone.append(Object.assign(document.createElement("p"), { className: "aide", textContent: objet.nom + " ne se fabrique pas (pas de recette dans les données du jeu)." }));
      return;
    }
    const n = Math.max(1, Number(nombre.value) || 1);
    const tete = document.createElement("p");
    tete.innerHTML = "";
    const b = document.createElement("b");
    b.textContent = n + " × " + objet.nom;
    tete.append(b, (r.metier ? " · " + r.metier + (r.niveau ? " niv. " + r.niveau : "") : ""));
    panierCommun.image(tete,objet.id);
    zone.append(tete,panierCommun.action(r.ingredients,n));
    const table = document.createElement("table");
    table.className = "calc-table";
    for (const ing of r.ingredients) {
      const tr = document.createElement("tr");
      tr.dataset.id = ing.id;
      tr.dataset.quantite = (ing.quantite || 1) * n;
      const q = document.createElement("td");
      q.textContent = (ing.quantite || 1) * n + " ×";
      const nm = document.createElement("td");
      nm.textContent = ing.nom + (ing.craftable ? " 🔨" : "");
      panierCommun.image(nm,ing.id);
      if (ing.craftable) nm.title = "Se fabrique aussi : cherche-le pour voir sa recette";
      const p = document.createElement("td");
      p.append(champPrix(ing.id, ing.nom));
      const st = document.createElement("td");
      st.className = "calc-sous-total";
      tr.append(q, nm, p, st);
      table.append(tr);
    }
    zone.append(table);
    const vente = document.createElement("p");
    vente.className = "calc-ligne";
    vente.append("Prix de vente de l'objet : ", champPrix(objet.id, objet.nom));
    zone.append(vente);
    const total = document.createElement("p");
    total.id = "calc-total";
    total.className = "calc-resultat";
    zone.append(total);
    totaux();
  }

  function totaux() {
    const t = $("calc-total");
    if (!t || !objet) return;
    const p = prix();
    let cout = 0, manquants = 0;
    for (const tr of zone.querySelectorAll("tr[data-id]")) {
      const u = p[tr.dataset.id] || 0;
      const q = Number(tr.dataset.quantite);
      tr.querySelector(".calc-sous-total").textContent = u ? kamas(u * q) : "";
      if (u) cout += u * q; else manquants++;
    }
    const n = Math.max(1, Number(nombre.value) || 1);
    let txt = "Coût total : " + kamas(cout) + " (" + kamas(cout / n) + " par objet)";
    if (manquants) txt += " · " + manquants + " prix manquant" + (manquants > 1 ? "s" : "");
    const v = p[objet.id] || 0;
    if(manquants)txt=txt.replace("Coût total","Sous-total connu")+" · marge indisponible";
    else txt+=" · seuil hors taxes "+kamas(Math.ceil(cout/n))+" par objet";
    if (v && !manquants) {
      const marge = v * n - cout;
      txt += " · " + (marge >= 0 ? "bénéfice " : "perte ") + kamas(Math.abs(marge));
    }
    t.textContent = txt+(v && !manquants?" hors taxes":"");
  }

  // ---------- Dégâts après résistances ----------
  function degats() {
    const d = Number($("calc-degats").value) || 0;
    let pc = Number($("calc-res-pc").value) || 0;
    const fixe = Number($("calc-res-fixe").value) || 0;
    const plafond = $("calc-joueur").checked;
    const note = plafond && pc > 50 ? " (plafonnée à 50 %)" : "";
    if (plafond) pc = Math.min(pc, 50);
    const recu = Math.max(0, Math.floor((d - fixe) * (1 - pc / 100)));
    $("calc-degats-resultat").textContent = "Dégâts reçus : " + recu.toLocaleString("fr-FR") + " sur " + d.toLocaleString("fr-FR") + note + " · réduction " + (d ? Math.round((1 - recu / d) * 100) : 0) + " %";
  }
  for (const id of ["calc-degats", "calc-res-pc", "calc-res-fixe", "calc-joueur"]) $(id).addEventListener("input", degats);
  degats();

  // ---------- Second écran (0.59.5) ----------
  const cible = $("ecran-cible");
  async function listerEcrans() {
    if (!cible) return;
    let liste = [];
    try { liste = await invoke("ecrans_liste"); } catch (_) {}
    cible.innerHTML = "";
    for (const e of liste) {
      const o = document.createElement("option");
      o.value = e.index;
      o.textContent = e.nom + " · " + e.largeur + "×" + e.hauteur + (e.principal ? " · principal" : "");
      cible.append(o);
    }
    // Par défaut : le premier écran qui n'est pas le principal (là où il n'y a pas le jeu).
    const autre = liste.find((e) => !e.principal);
    if (autre) cible.value = autre.index;
    $("ecran-envoyer").disabled = !liste.length;
    $("ecran-aide").dataset.nombre = liste.length;
    if (liste.length < 2) $("ecran-aide").textContent = "Un seul écran détecté pour l'instant. Branche le second écran, puis reviens ici : il apparaîtra dans la liste.";
  }
  if (cible) {
    cible.addEventListener("focus", listerEcrans);
    $("ecran-envoyer").addEventListener("click", async () => {
      try {
        const n = await invoke("envoyer_sur_ecran", { index: Number(cible.value), avecPrincipale: $("ecran-principale").checked });
        if (window.message) window.message(n ? n + " fenêtre(s) envoyée(s) sur " + cible.options[cible.selectedIndex].textContent.split(" · ")[0] + "." : "Aucune fenêtre d'aide ouverte pour l'instant.");
      } catch (e) { if (window.message) window.message(String(e), "erreur"); }
    });
    listerEcrans();
  }
})();
