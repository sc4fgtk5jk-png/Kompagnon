// Mode sûr (onglet Outils, Dépannage) : fonctions coupées après un plantage, bouton Réactiver,
// rapport de plantage à copier (jamais envoyé tout seul).
(function () {
  const el = (id) => document.getElementById(id);
  if (!el("mode-sur")) return;
  let rapport = null;

  async function charger() {
    let etat = { incidents: [], rapport: null };
    try { etat = await invoke("mode_sur"); } catch (_) {}
    rapport = etat.rapport || null;
    const liste = (etat.incidents || []);
    el("mode-sur").hidden = liste.length === 0;
    el("copier-rapport").hidden = !rapport;
    const ul = el("mode-sur-liste");
    ul.innerHTML = "";
    for (const i of liste) {
      const li = document.createElement("li");
      li.dataset.cle = i.cle;
      li.innerHTML = '<span><strong></strong><br><small></small></span><button class="lien">Réactiver</button>';
      li.querySelector("strong").textContent = (i.coupee ? "⛔ " : "⚠ ") + i.nom;
      li.querySelector("small").textContent = (i.fois >= 2 ? "Coupée au lancement (2 plantages de suite)" : "Coupée jusqu'au prochain lancement") + " — " + i.date;
      li.querySelector("button").addEventListener("click", async () => {
        try { await invoke("reactiver_fonction", { cle: i.cle }); } catch (_) {}
        if (typeof message === "function") message(i.nom + " : réactivée, elle redémarre au prochain lancement de Kompagnon.");
        charger();
      });
      ul.appendChild(li);
    }
    const p = document.getElementById("pastille-outils");
    if (p && liste.length) { p.hidden = false; p.textContent = "🛡"; }
  }

  el("copier-rapport").addEventListener("click", async () => {
    if (!rapport) return;
    try { await navigator.clipboard.writeText(rapport); } catch (_) {}
    if (typeof message === "function") message("Rapport copié : colle-le où tu veux (rien n'a été envoyé).");
  });

  (async () => {
    await charger();
    try {
      await listen("mode-sur", (e) => {
        if (typeof message === "function") message("🛡 " + e.payload.nom + " a planté : coupée, Kompagnon continue (détails dans Outils > Dépannage).", "erreur");
        charger();
      });
    } catch (_) {}
  })();
})();
