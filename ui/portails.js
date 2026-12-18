// Panneau des portails de dimension (feuille de route 0.56), onglet Carte.
// Les portails de l'Enutrosor, Srambad, Xélorium et Ecaflipus changent de place : le joueur colle
// la position vue en jeu ou dans le chat (« /travel x,y », « [x,y] », « x,y »), Kompagnon garde la
// date et montre l'ancienneté. Clic sur /travel = commande copiée. Rien n'est lu dans le jeu.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-portails")) return;
  const invoke = window.__TAURI__.core.invoke;
  const CLE = "portails";
  const DIMENSIONS = ["Enutrosor", "Srambad", "Xélorium", "Ecaflipus"];
  const JOUR = 86400000;

  const lire = () => { try { return JSON.parse(localStorage.getItem(CLE) || "{}") || {}; } catch (_) { return {}; } };
  function ecrire(d) { try { localStorage.setItem(CLE, JSON.stringify(d)); } catch (_) {} }

  // Même formats que le presse-papier de la carte : « /travel 4,-18 », « [4,-18] », « 4,-18 ».
  function lireCoordonnees(texte) {
    const m = String(texte || "").replace(/[−–]/g, "-").match(/(-?\d{1,3})\s*[,;.]\s*(-?\d{1,3})/);
    if (!m) return null;
    const x = +m[1], y = +m[2];
    return Math.abs(x) <= 150 && Math.abs(y) <= 150 ? [x, y] : null;
  }

  function anciennete(date) {
    const ms = Date.now() - date;
    const j = Math.floor(ms / JOUR);
    const h = Math.floor(ms / 3600000);
    const texte = h < 1 ? "à l'instant" : h < 24 ? "il y a " + h + " h" : "il y a " + j + " j";
    return [texte, j < 2 ? "frais" : j < 7 ? "vieux" : "perime"];
  }

  function noter(nom, xy) {
    const d = lire();
    d[nom] = { x: xy[0], y: xy[1], date: Date.now() };
    ecrire(d);
    afficher();
    if (window.message) window.message("Portail " + nom + " : [" + xy.join(",") + "] noté.");
  }

  function afficher() {
    const d = lire();
    const zone = $("portails-liste");
    zone.replaceChildren();
    for (const nom of DIMENSIONS) {
      const p = d[nom];
      const ligne = document.createElement("div");
      ligne.className = "portail";
      ligne.dataset.nom = nom;
      const titre = document.createElement("span");
      titre.className = "portail-nom";
      titre.textContent = nom;
      const pos = document.createElement("span");
      pos.className = "portail-pos";
      const age = document.createElement("span");
      age.className = "portail-age";
      if (p) {
        const [t, etat] = anciennete(p.date);
        pos.textContent = "[" + p.x + "," + p.y + "]";
        age.textContent = t + (etat === "perime" ? " · à revérifier" : "");
        age.classList.add(etat);
      } else {
        pos.textContent = "position inconnue";
        pos.classList.add("vide");
      }
      const travel = document.createElement("button");
      travel.className = "lien";
      travel.textContent = "/travel";
      travel.disabled = !p;
      travel.title = "Copie /travel vers ce portail";
      travel.addEventListener("click", async () => {
        const cmd = "/travel " + p.x + "," + p.y;
        try { await invoke("copier", { texte: cmd }); if (window.message) window.message("Copié : " + cmd); } catch (e) { if (window.message) window.message(String(e), "erreur"); }
      });
      const coller = document.createElement("button");
      coller.className = "lien";
      coller.textContent = "📋 Coller";
      coller.title = "Prend la position copiée (chat, /travel, [x,y]) dans le presse-papier";
      coller.addEventListener("click", async () => {
        let xy = null;
        try { xy = await invoke("presse_papier_coordonnees"); } catch (_) {}
        if (xy) noter(nom, xy);
        else if (window.message) window.message("Pas de coordonnées dans le presse-papier : copie d'abord la position du portail (ex. /travel 4,-18).", "erreur");
      });
      const editer = document.createElement("button");
      editer.className = "lien";
      editer.textContent = "✎";
      editer.title = "Taper la position à la main";
      editer.addEventListener("click", () => {
        const champ = document.createElement("input");
        champ.type = "text";
        champ.placeholder = "x,y";
        champ.className = "portail-champ";
        champ.value = p ? p.x + "," + p.y : "";
        const valider = () => { const xy = lireCoordonnees(champ.value); if (xy) noter(nom, xy); else afficher(); };
        champ.addEventListener("keydown", (e) => { if (e.key === "Enter") valider(); if (e.key === "Escape") afficher(); });
        champ.addEventListener("blur", valider);
        pos.replaceWith(champ);
        champ.focus();
      });
      ligne.append(titre, pos, age, travel, coller, editer);
      zone.append(ligne);
    }
  }

  window.addEventListener("storage", (e) => { if (e.key === CLE) afficher(); });
  setInterval(afficher, 60000);
  afficher();
  window.__portails = { lireCoordonnees, anciennete, afficher };
})();
