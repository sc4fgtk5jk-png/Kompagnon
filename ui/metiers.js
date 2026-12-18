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

  // « Coût » d'une recette : nombre total de ressources (moins il y en a, moins c'est cher à faire en série).
  const cout = (r) => r.ingredients.reduce((a, i) => a + i.quantite, 0);
  function meilleures(recettes, n) {
    return recettes.filter((r) => r.niveau === n).sort((a, b) => cout(a) - cout(b) || a.ingredients.length - b.ingredients.length).slice(0, 3);
  }

  function carteRecette(r, principale) {
    const c = el("div", "metier-recette" + (principale ? " principale" : ""));
    const t = el("div", "metier-recette-tete");
    const nom = el("button", "metier-nom", r.nom);
    nom.title = "Copier le nom (pour la recherche de l'atelier ou de l'HDV)";
    nom.addEventListener("click", async () => { try { await invoke("copier", { texte: r.nom }); } catch (_) {} });
    t.append(nom, el("span", "note", "niv. " + r.niveau));
    c.append(t);
    const ul = el("ul", "metier-ingredients");
    for (const i of r.ingredients) {
      const li = el("li");
      li.append(el("b", "", i.quantite + " ×"), " " + i.nom);
      ul.append(li);
    }
    c.append(ul);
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
      opts.forEach((r, i) => grille.append(carteRecette(r, i === 0)));
      maintenant.append(grille);
      if (opts.length > 1) maintenant.append(el("p", "note", "La première demande le moins de ressources ; les autres sont des alternatives du même niveau."));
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
        li.append(el("span", "metier-plage", n + (fin > n ? "–" + fin : "")), el("span", "metier-quoi", r.nom), el("span", "note", r.ingredients.map((x) => x.quantite + " " + x.nom).join(", ")));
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
