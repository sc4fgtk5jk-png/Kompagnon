// Rubriques repliables des onglets Outils et Réglages (0.59.9) : un clic sur le titre ouvre
// ou ferme la rubrique ; repliée, elle montre une ligne de résumé. Les rubriques ouvertes
// sont retenues (localStorage « rubriques-ouvertes »). Par défaut seuls les minuteurs sont ouverts.
(function () {
  const CLE = "rubriques-ouvertes";
  let ouvertes;
  try { ouvertes = JSON.parse(localStorage.getItem(CLE) || "null"); } catch (_) { ouvertes = null; }
  if (!Array.isArray(ouvertes) && ouvertes !== "*") ouvertes = ["section-minuteurs"];
  const estOuverte = (id) => ouvertes === "*" || ouvertes.includes(id);
  function retenir() {
    if (ouvertes === "*") return;
    try { localStorage.setItem(CLE, JSON.stringify(ouvertes)); } catch (_) {}
  }
  const sections = document.querySelectorAll('.panneau[data-panneau="outils"] > section, .panneau[data-panneau="reglages"] > section');
  const actions=new WeakMap();
  for (const sec of sections) {
    const tete = sec.firstElementChild;
    const titre = tete && (tete.tagName === "H2" ? tete : tete.querySelector("h2"));
    if (!titre) continue;
    sec.classList.add("repliable");
    titre.setAttribute("role", "button");
    titre.tabIndex = 0;
    if (sec.dataset.resume) {
      const r = document.createElement("p");
      r.className = "resume-repli aide";
      r.textContent = sec.dataset.resume;
      tete.after(r);
    }
    const appliquer = () => {
      const o = estOuverte(sec.id);
      sec.classList.toggle("replie", !o);
      titre.setAttribute("aria-expanded", o ? "true" : "false");
    };
    const basculer = () => {
      if (ouvertes === "*") ouvertes = Array.from(sections).map((x) => x.id);
      if (estOuverte(sec.id)) ouvertes = ouvertes.filter((x) => x !== sec.id);
      else ouvertes.push(sec.id);
      retenir();
      appliquer();
    };
    actions.set(sec,basculer);
    titre.addEventListener("click", basculer);
    titre.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); basculer(); } });
    appliquer();
  }
  // Ouvre une rubrique (lien « 💬 Avis » de l'en-tête, par exemple).
  window.ouvrirRubrique = (id) => {
    const sec = document.getElementById(id);
    if (!sec || !sec.classList.contains("replie")) return;
    actions.get(sec)?.();
  };
})();
