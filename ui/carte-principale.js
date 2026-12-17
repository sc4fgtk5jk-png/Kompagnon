// Mini-map dans l'onglet Outils : montée la première fois que l'onglet est ouvert
// (la carte du monde n'est téléchargée que si on s'en sert).
(function () {
  const zone = document.getElementById("carte-principale");
  if (!zone || !window.KompagnonCarte) return;
  const panneau = zone.closest(".panneau");
  let montee = false;
  function verifier() {
    if (montee || (panneau && panneau.hidden)) return;
    montee = true;
    window.KompagnonCarte.monter(zone);
  }
  if (panneau) new MutationObserver(verifier).observe(panneau, { attributes: true, attributeFilter: ["hidden"] });
  verifier();
  const detacher = document.getElementById("carte-detacher");
  if (detacher) detacher.addEventListener("click", () => {
    const c = document.getElementById("carte-visible");
    if (c) c.checked = true;
    window.__TAURI__.core.invoke("afficher_carte", { visible: true }).catch(() => {});
  });
})();
