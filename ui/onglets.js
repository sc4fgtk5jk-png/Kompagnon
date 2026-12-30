// Onglets de la fenêtre principale (feuille de route 0.55) : Carte, Quêtes, Donjons, Équipe,
// Outils, Réglages (0.59.9). L'onglet choisi est retenu (localStorage « onglet-principal »). Ctrl+1…6 pour changer.
// Les pastilles d'onglet reprennent le résumé de la checklist et des minuteurs.
(function () {
  const CLE = "onglet-principal";
  const boutons = Array.from(document.querySelectorAll("#onglets [data-onglet]"));
  const accueil = document.getElementById("home");
  const panneaux = Array.from(document.querySelectorAll(".panneau[data-panneau]"));
  if (!boutons.length) return;
  const noms = boutons.map((b) => b.dataset.onglet);

  // Anciens onglets (0.51 à 0.55) → nouveaux, pour retrouver la rubrique où on était.
  const ANCIENS = { team: "equipe", combat: "equipe", journee: "quetes" };
  function choisir(nom, retenir = true) {
    const combat = nom === "combat";
    const overlays = nom === "en-jeu";
    if (overlays) nom = "reglages";
    if (ANCIENS[nom]) nom = ANCIENS[nom];
    if (!noms.includes(nom)) nom = noms[0];
    for (const b of boutons) {
      const actif = b.dataset.onglet === nom;
      b.classList.toggle("actif", actif);
      b.setAttribute("aria-selected", actif ? "true" : "false");
      b.tabIndex = actif ? 0 : -1;
    }
    for (const p of panneaux) p.hidden = p.dataset.panneau !== nom;
    accueil.hidden = nom !== "accueil";
    document.body.dataset.onglet = nom;
    document.getElementById("page-title").textContent = boutons[noms.indexOf(nom)].children[1].textContent;
    document.dispatchEvent(new Event("rubrique-visible"));
    if (combat) window.ouvrirRubrique("section-combat");
    if (retenir) { try { localStorage.setItem(CLE, nom); } catch (_) {} }
    window.scrollTo(0, 0);
    if (overlays) {
      window.ouvrirRubrique("section-en-jeu");
      document.getElementById("section-en-jeu").scrollIntoView({block:"start"});
    }
  }
  window.choisirOnglet = choisir;
  // La barre flottante peut demander un onglet (bouton Donjon, Carte…).
  try { window.__TAURI__.event.listen("ouvrir-onglet", (e) => choisir(String(e.payload || ""))); } catch (_) {}

  for (const b of boutons) b.addEventListener("click", () => choisir(b.dataset.onglet));

  // Flèches gauche/droite quand un onglet a le focus.
  document.getElementById("onglets").addEventListener("keydown", (e) => {
    if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) return;
    const i = noms.indexOf(document.body.dataset.onglet);
    const j = (i + ((e.key === "ArrowRight" || e.key === "ArrowDown") ? 1 : noms.length - 1)) % noms.length;
    choisir(noms[j]);
    boutons[j].focus();
    e.preventDefault();
  });

  // Ctrl+1…6 (pas pendant la saisie d'un raccourci : la case garde la touche).
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    if (document.activeElement && document.activeElement.classList.contains("raccourci")) return;
    const n = Number(e.key);
    if (n >= 1 && n < noms.length) { choisir(noms[n]); e.preventDefault(); }
  });

  let depart = null;
  try { depart = localStorage.getItem(CLE); } catch (_) {}
  choisir(depart || noms[1], false);

  // Pastilles : « 2/4 » pour la checklist, nombre de minuteurs en cours.
  function pastille(id, texte, classe) {
    const p = document.getElementById(id);
    if (!p) return;
    p.hidden = !texte;
    p.textContent = texte || "";
    p.className = "pastille" + (classe ? " " + classe : "");
  }
  function majPastilles() {
    const ck = document.getElementById("checklist-resume");
    if (ck) {
      const t = ck.textContent || "";
      const m = t.match(/(\d+)\/(\d+)/);
      if (ck.classList.contains("tout-fini")) pastille("pastille-journee", "✓", "ok");
      else pastille("pastille-journee", m ? m[1] + "/" + m[2] : "");
    }
    const minu = document.getElementById("minu-liste");
    if (minu) {
      const fini = minu.querySelectorAll(".minu.fini").length;
      const enCours = minu.querySelectorAll(".minu:not(.fini):not(.pause):not(.arrete)").length;
      if (fini) pastille("pastille-outils", "⏰ " + fini, "alerte");
      else pastille("pastille-outils", enCours ? String(enCours) : "");
    }
  }
  // Boutons « Guide de quêtes », « Chasse au trésor »… : ils cochent la case correspondante
  // (même effet que dans Réglages → Affichage → Fenêtres par-dessus le jeu) et montrent si c'est ouvert.
  const boutonsCases = Array.from(document.querySelectorAll("button[data-case]"));
  function majBoutonsCases() {
    for (const b of boutonsCases) {
      const c = document.getElementById(b.dataset.case);
      b.classList.toggle("actif", !!(c && c.checked));
    }
  }
  for (const b of boutonsCases) {
    b.addEventListener("click", () => {
      const c = document.getElementById(b.dataset.case);
      if (c && !c.disabled) { c.checked = !c.checked; c.dispatchEvent(new Event("change",{bubbles:true})); }
      majBoutonsCases();
    });
    const c = document.getElementById(b.dataset.case);
    if (c) c.addEventListener("change", majBoutonsCases);
  }
  setTimeout(majBoutonsCases, 800);

  const obs = new MutationObserver(majPastilles);
  for (const id of ["checklist-resume", "minu-liste"]) {
    const z = document.getElementById(id);
    if (z) obs.observe(z, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  }
  majPastilles();
})();
