// Réglages de la barre flottante (onglet Outils, section Affichage) : repli automatique,
// aimant des bords, boutons gardés et leur ordre. Tout s'applique tout de suite.
(function () {
  const el = (id) => document.getElementById(id);
  if (!el("barre-reglages")) return;
  const cfg = () => (typeof config !== "undefined" ? config : {});
  const NOMS = {
    carte: "🗺 Mini-map", quetes: "G Guide de quêtes", chasse: "CT Chasse au trésor", pl: "PL Carnet PL",
    vignettes: "▦ Vignettes", son: "🔉 Pause du mixeur de son", kompagnon: "☰ Ouvrir Kompagnon",
  };
  const TOUS = Object.keys(NOMS);
  const PAR_DEFAUT = ["carte", "quetes", "chasse", "pl", "son", "kompagnon"];

  // Ordre affiché : d'abord les boutons gardés (dans leur ordre), puis les autres.
  function ordre() {
    const gardes = (Array.isArray(cfg().barre_boutons) ? cfg().barre_boutons : PAR_DEFAUT).filter((b) => NOMS[b]);
    return { gardes, liste: gardes.concat(TOUS.filter((b) => !gardes.includes(b))) };
  }

  async function enregistrer(gardes) {
    const c = cfg();
    c.barre_boutons = gardes;
    c.barre_repli_s = Number(el("barre-repli").value) || 0;
    c.barre_aimantee = el("barre-aimant").checked;
    try {
      await invoke("reglage_barre_options", { repliS: c.barre_repli_s, boutons: gardes, aimantee: c.barre_aimantee });
    } catch (e) { if (typeof message === "function") message(String(e), "erreur"); }
  }

  function afficher() {
    const c = cfg();
    el("barre-repli").value = String(c.barre_repli_s || 0);
    if (!el("barre-repli").value) el("barre-repli").value = "0";
    el("barre-aimant").checked = c.barre_aimantee !== false;
    const { gardes, liste } = ordre();
    const ul = el("barre-boutons");
    ul.innerHTML = "";
    liste.forEach((id) => {
      const li = document.createElement("li");
      li.dataset.bouton = id;
      const garde = gardes.includes(id);
      li.className = garde ? "" : "masque";
      li.innerHTML = '<label class="case"><input type="checkbox"> <span></span></label><span class="fleches"><button class="lien haut" title="Monter">▲</button><button class="lien bas" title="Descendre">▼</button></span>';
      li.querySelector("span").textContent = NOMS[id];
      const caseB = li.querySelector("input");
      caseB.checked = garde;
      caseB.addEventListener("change", () => {
        const g = ordre().gardes.filter((b) => b !== id);
        if (caseB.checked) g.push(id);
        enregistrer(g).then(afficher);
      });
      const bouger = (d) => {
        const g = ordre().gardes.slice();
        const i = g.indexOf(id);
        const j = i + d;
        if (i < 0 || j < 0 || j >= g.length) return;
        [g[i], g[j]] = [g[j], g[i]];
        enregistrer(g).then(afficher);
      };
      li.querySelector(".haut").addEventListener("click", () => bouger(-1));
      li.querySelector(".bas").addEventListener("click", () => bouger(1));
      li.querySelector(".haut").disabled = !garde || gardes.indexOf(id) === 0;
      li.querySelector(".bas").disabled = !garde || gardes.indexOf(id) === gardes.length - 1;
      ul.appendChild(li);
    });
  }

  // Overlay compact, opacité, clic à travers, ancienne interface.
  function afficherOverlay() {
    const c = cfg();
    if (!el("overlay-compact")) return;
    el("overlay-compact").checked = !!c.overlay_compact;
    const o = Number(c.overlay_opacite) || 100;
    el("overlay-opacite").value = o;
    el("overlay-opacite-valeur").textContent = o + " %";
    el("overlay-clic").checked = !!c.overlay_clic_travers;
    el("ancienne-interface").checked = !!c.ancienne_interface;
    if (el("donjon-detection")) el("donjon-detection").value = c.donjon_detection || "suggerer";
    document.body.classList.toggle("ancienne-interface", !!c.ancienne_interface);
  }
  async function reglerOverlay() {
    const c = cfg();
    c.overlay_compact = el("overlay-compact").checked;
    c.overlay_opacite = Number(el("overlay-opacite").value) || 100;
    el("overlay-opacite-valeur").textContent = c.overlay_opacite + " %";
    try { await invoke("reglage_overlay", { compact: c.overlay_compact, opacite: c.overlay_opacite }); } catch (_) {}
  }
  function brancherOverlay() {
    if (!el("overlay-compact")) return;
    el("overlay-compact").addEventListener("change", reglerOverlay);
    el("overlay-opacite").addEventListener("input", () => { el("overlay-opacite-valeur").textContent = el("overlay-opacite").value + " %"; });
    el("overlay-opacite").addEventListener("change", reglerOverlay);
    el("overlay-clic").addEventListener("change", async () => {
      cfg().overlay_clic_travers = el("overlay-clic").checked;
      try { await invoke("reglage_clic_travers", { actif: el("overlay-clic").checked }); } catch (_) {}
    });
    el("ancienne-interface").addEventListener("change", async () => {
      cfg().ancienne_interface = el("ancienne-interface").checked;
      afficherOverlay();
      try { await invoke("reglage_ancienne_interface", { active: cfg().ancienne_interface }); } catch (_) {}
    });
    if (el("donjon-detection")) el("donjon-detection").addEventListener("change", async () => {
      cfg().donjon_detection = el("donjon-detection").value;
      try { await invoke("reglage_donjon_detection", { mode: cfg().donjon_detection }); } catch (_) {}
    });
    const r = el("r-clic-travers");
    if (r && typeof brancherCaseRaccourci === "function" && typeof attribuer === "function") {
      brancherCaseRaccourci(r, cfg().raccourci_clic_travers, (v) => attribuer(v, (x) => (cfg().raccourci_clic_travers = x)));
    }
  }

  async function demarrer() {
    for (let i = 0; i < 60 && !(cfg().persos && "mixeur_niveau" in cfg()); i++) await new Promise((r) => setTimeout(r, 100));
    brancherOverlay();
    afficherOverlay();
    el("barre-repli").addEventListener("change", () => enregistrer(ordre().gardes));
    el("barre-aimant").addEventListener("change", () => enregistrer(ordre().gardes));
    afficher();
    try {
      await listen("config-maj", (e) => {
        const c = cfg();
        for (const k of ["barre_boutons", "barre_repli_s", "barre_aimantee", "barre_etat", "overlay_compact", "overlay_opacite", "overlay_clic_travers", "ancienne_interface"]) {
          if (e.payload && e.payload[k] !== undefined) c[k] = e.payload[k];
        }
        afficher();
        afficherOverlay();
      });
      await listen("clic-travers", (e) => { cfg().overlay_clic_travers = !!e.payload; afficherOverlay(); });
    } catch (_) {}
  }
  demarrer();
})();
