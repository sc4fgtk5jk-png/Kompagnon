// Fiches de classe (feuille de route 0.59, « fiche Bellaphone ») : sorts d'une classe, du
// premier obtenu au dernier, avec PA, portée, lancers par tour et relance (données DofusDB).
// Chargé à la première ouverture de l'onglet Équipe seulement.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-classes")) return;
  const { invoke } = window.__TAURI__.core;
  let charge = false;

  function ligne(s) {
    const tr = document.createElement("tr");
    const cel = (t, c) => { const td = document.createElement("td"); td.textContent = t; if (c) td.className = c; tr.appendChild(td); };
    cel(s.niveau ? "niv. " + s.niveau : "");
    const n = document.createElement("td");
    const b = document.createElement("b");
    b.textContent = s.nom;
    n.appendChild(b);
    tr.appendChild(n);
    cel(s.pa + " PA");
    cel((s.portee_min === s.portee_max ? s.portee_max : s.portee_min + "–" + s.portee_max) + " PO" + (s.portee_modifiable ? " (modifiable)" : "") + (s.en_ligne ? " · en ligne" : ""));
    cel((s.lancers_par_tour ? s.lancers_par_tour + "×/tour" : "") + (s.relance ? (s.lancers_par_tour ? " · " : "") + "relance " + s.relance + " t." : ""));
    cel(s.description, "desc");
    return tr;
  }

  async function afficher(id) {
    const z = $("classe-fiche");
    z.innerHTML = '<p class="aide">Chargement…</p>';
    try {
      const f = await invoke("classe_fiche", { id: Number(id) });
      z.innerHTML = "";
      if (f.description) { const p = document.createElement("p"); p.className = "aide"; p.textContent = f.description; z.appendChild(p); }
      const t = document.createElement("table");
      t.className = "classe-sorts";
      t.innerHTML = "<tr><th>Obtenu</th><th>Sort</th><th>Coût</th><th>Portée</th><th>Lancers</th><th>Effet</th></tr>";
      for (const s of f.sorts) t.appendChild(ligne(s));
      z.appendChild(t);
    } catch (e) {
      z.innerHTML = "";
      const p = document.createElement("p"); p.className = "erreur"; p.textContent = String(e);
      const b = document.createElement("button"); b.textContent = "↻ Réessayer"; b.addEventListener("click", () => afficher(id));
      z.append(p, b);
    }
  }

  async function charger() {
    if (charge) return;
    charge = true;
    afficher($("classe-choix").value);
    try {
      const l = await invoke("classes_liste");
      const sel = $("classe-choix");
      const v = sel.value;
      sel.innerHTML = "";
      for (const c of l) sel.appendChild(new Option(c.nom, c.id));
      sel.value = v;
    } catch (_) {}
  }
  $("classe-choix").addEventListener("change", () => afficher($("classe-choix").value));
  const panneau = $("section-classes").closest(".panneau");
  if (panneau) new MutationObserver(() => { if (!panneau.hidden) charger(); }).observe(panneau, { attributes: true, attributeFilter: ["hidden"] });
  if (!panneau || !panneau.hidden) charger();
})();
