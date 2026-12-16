// Taille des fenêtres en jeu (barre, guide, carnet PL, chasse).
// Réglée depuis la fenêtre principale, gardée dans localStorage « taille-jeu »
// (0.8 = petite, 0.9 = compacte, 1 = normale, 1.15 = grande) et appliquée tout de suite
// à toutes les fenêtres ouvertes (événement Tauri + événement storage en secours).
(function () {
  const CLE = "taille-jeu";
  function lire() {
    let v = NaN;
    try { v = parseFloat(localStorage.getItem(CLE)); } catch (_) {}
    return v >= 0.7 && v <= 1.3 ? v : 1;
  }
  function appliquer(v) {
    const cadre = document.getElementById("cadre");
    if (!cadre) return;
    cadre.style.zoom = v === 1 ? "" : String(v);
    // La barre recalcule sa taille de fenêtre quand son contenu change.
    window.dispatchEvent(new Event("taille-jeu"));
  }
  function demarrer() {
    appliquer(lire());
    window.addEventListener("storage", (e) => { if (e.key === CLE) appliquer(lire()); });
    try {
      window.__TAURI__.event.listen("taille-jeu", (e) => {
        const v = parseFloat(e.payload);
        appliquer(v >= 0.7 && v <= 1.3 ? v : lire());
      });
    } catch (_) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
