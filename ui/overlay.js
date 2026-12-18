// Overlay compact et opacité commune (feuille de route 0.55), pour les fenêtres posées sur le
// jeu : guide, PL, chasse, carte. Réglé dans l'onglet Outils, appliqué tout de suite.
// Le clic à travers est fait par Windows (Rust) ; ici on montre seulement un petit 👻.
(function () {
  if (!window.__TAURI__) return;
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;

  const style = document.createElement("style");
  style.textContent = `
    html.overlay-compact body { font-size: 11px; }
    html.overlay-compact .aide, html.overlay-compact .astuce, html.overlay-compact .sous-titre-aide { display: none !important; }
    html.overlay-compact h1, html.overlay-compact h2 { margin-top: 2px !important; margin-bottom: 2px !important; font-size: 12px !important; }
    html.overlay-compact button, html.overlay-compact select, html.overlay-compact input { padding-top: 1px !important; padding-bottom: 1px !important; }
    #overlay-fantome { position: fixed; right: 4px; bottom: 4px; z-index: 99999; font-size: 12px; opacity: 0.8;
      pointer-events: none; background: rgba(10, 14, 28, 0.75); border-radius: 8px; padding: 0 4px; }
  `;
  document.head.appendChild(style);

  function appliquer(c) {
    if (!c) return;
    window.__overlayDernier = c;
    const html = document.documentElement;
    html.classList.toggle("overlay-compact", !!c.overlay_compact);
    const o = Math.min(100, Math.max(20, Number(c.overlay_opacite) || 100));
    html.style.opacity = o < 100 ? String(o / 100) : "";
    let f = document.getElementById("overlay-fantome");
    if (c.overlay_clic_travers && !f) {
      f = document.createElement("div");
      f.id = "overlay-fantome";
      f.textContent = "👻";
      f.title = "Clic à travers : la souris passe vers le jeu";
      document.body.appendChild(f);
    } else if (!c.overlay_clic_travers && f) {
      f.remove();
    }
  }
  window.__overlay = { appliquer };

  async function demarrer() {
    try { appliquer(await invoke("lire_config")); } catch (_) {}
    try {
      await listen("config-maj", (e) => appliquer(e.payload));
      await listen("clic-travers", (e) => appliquer(Object.assign({}, window.__overlayDernier || {}, { overlay_clic_travers: !!e.payload })));
    } catch (_) {}
  }
  if (document.body) demarrer(); else document.addEventListener("DOMContentLoaded", demarrer);
})();
