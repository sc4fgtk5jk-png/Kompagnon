// Paquet de données séparé de l'exe (0.56.10), Outils › Mises à jour : version utilisée,
// vérification, retour aux données d'avant ou à celles de l'appli. Les changements servent au
// prochain démarrage (les données sont lues une fois au lancement).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("donnees-version")) return;
  const { invoke } = window.__TAURI__.core;
  const dire = (t, type) => { if (window.message) window.message(t, type); };

  function afficher(e) {
    if (!e) return;
    $("donnees-version").textContent = e.version ? "paquet " + e.version : "celles de l'appli";
    const infos = [];
    if (e.en_attente) infos.push("Nouveau paquet " + e.en_attente + " prêt : il servira au prochain démarrage.");
    if (e.derniere_verif) infos.push("Dernière vérification : " + e.derniere_verif + (e.erreur ? " (" + e.erreur + ")" : ""));
    $("donnees-info").textContent = infos.join(" ");
    $("donnees-revenir").hidden = !e.precedente;
    $("donnees-revenir").title = e.precedente ? "Remet le paquet " + e.precedente + " (au prochain démarrage)" : "";
    $("donnees-integrees").hidden = !(e.version || e.en_attente);
  }
  const rafraichir = () => invoke("donnees_etat").then(afficher).catch(() => {});

  $("donnees-verifier").addEventListener("click", async () => {
    $("donnees-verifier").disabled = true;
    try {
      const e = await invoke("donnees_verifier");
      afficher(e);
      dire(e.en_attente ? "📦 Nouvelles données téléchargées : elles serviront au prochain démarrage." : "📦 Les données sont à jour.");
    } catch (err) { dire("Données : " + String(err), "erreur"); }
    $("donnees-verifier").disabled = false;
  });
  $("donnees-revenir").addEventListener("click", () => invoke("donnees_revenir").then((e) => { afficher(e); dire("↩ Données d'avant remises : redémarre Kompagnon pour les utiliser."); }).catch((err) => dire(String(err), "erreur")));
  $("donnees-integrees").addEventListener("click", () => invoke("donnees_integrees").then((e) => { afficher(e); dire("Données de l'appli reprises au prochain démarrage."); }).catch((err) => dire(String(err), "erreur")));
  // Alerte « nouvelles données » (0.59) : arrivées en fond, après un patch du jeu par exemple.
  try {
    window.__TAURI__.event.listen("donnees-maj", (e) => {
      rafraichir();
      const v = e && e.payload && (e.payload.version || (typeof e.payload === "string" ? e.payload : ""));
      dire("📦 Nouvelles données Kompagnon" + (v ? " (" + v + ")" : "") + " téléchargées : elles serviront au prochain démarrage. Réglages › Mises à jour pour revenir en arrière.");
    });
  } catch (_) {}
  rafraichir();
})();
