// Avis et suggestions (0.59.7) : avis général (note + texte) dans l'onglet Outils, et
// « Signaler une erreur » sur chaque fiche de donjon (window.__signalerDonjon).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-avis")) return;
  const invoke = window.__TAURI__.core.invoke;
  let note = 0;
  const etoiles = Array.from(document.querySelectorAll("#avis-etoiles button"));
  function dessiner() { etoiles.forEach((b) => { b.textContent = Number(b.dataset.note) <= note ? "★" : "☆"; }); }
  etoiles.forEach((b) => b.addEventListener("click", () => { const n = Number(b.dataset.note); note = note === n ? 0 : n; dessiner(); }));

  async function envoyer(genre, n, texte, donjon) {
    await invoke("envoyer_avis", { genre, note: n, texte, donjon: donjon || null });
  }
  window.__envoyerAvis = envoyer;

  $("avis-envoyer").addEventListener("click", async () => {
    const etat = $("avis-etat");
    etat.textContent = "Envoi…";
    try {
      await envoyer($("avis-genre").value, note, $("avis-texte").value);
      $("avis-texte").value = "";
      note = 0; dessiner();
      etat.textContent = "✔ Merci, ton avis est bien parti !";
    } catch (e) { etat.textContent = "✖ " + e; }
  });
  $("avis-lien").addEventListener("click", () => {
    if (window.choisirOnglet) window.choisirOnglet("reglages");
    if (window.ouvrirRubrique) window.ouvrirRubrique("section-avis");
    $("section-avis").scrollIntoView({ block: "start" });
    $("avis-texte").focus();
  });
})();
