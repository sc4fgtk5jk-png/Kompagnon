// Parcours d'une soirée (feuille de route 0.57) : jusqu'à 3 donjons choisis dans les fiches,
// remis dans l'ordre le plus court (zaap le plus proche de chaque entrée, puis la marche).
// Rien n'est envoyé au jeu : un clic copie le /travel de l'entrée.
(function () {
  const el = (id) => document.getElementById(id);
  if (!el("soiree")) return;
  const CLE = "soiree-donjons";
  const lire = () => { try { return JSON.parse(localStorage.getItem(CLE) || "[]"); } catch (_) { return []; } };
  const ecrire = (l) => { try { localStorage.setItem(CLE, JSON.stringify(l)); } catch (_) {} };
  let numero = 0;

  function contient(id) { return lire().some((d) => d.id === id); }
  function basculer(id, nom) {
    let l = lire();
    if (l.some((d) => d.id === id)) l = l.filter((d) => d.id !== id);
    else {
      if (l.length >= 3) {
        if (typeof message === "function") message("Ta soirée a déjà 3 donjons : retires-en un d'abord.");
        return;
      }
      l.push({ id, nom });
    }
    ecrire(l);
    afficher();
  }

  async function copier(x, y, nom) {
    try { await invoke("copier", { texte: `/travel ${x},${y}` }); } catch (_) {}
    if (typeof message === "function") message(`/travel ${x},${y} copié (${nom}) : colle-le dans le chat du jeu.`);
  }

  function ligne(e, i) {
    const li = document.createElement("li");
    li.className = "soiree-etape";
    const t = document.createElement("b");
    t.textContent = e.nom;
    li.appendChild(t);
    const d = document.createElement("span");
    d.className = "soiree-detail";
    if (!e.entree) d.textContent = " · entrée inconnue";
    else if (e.a_pied) d.textContent = ` · à pied depuis ${i ? "le donjon d'avant" : "ta position"} : ${e.marche} carte${e.marche > 1 ? "s" : ""} · entrée [${e.entree[0]},${e.entree[1]}]`;
    else if (e.zaap) d.textContent = ` · zaap [${e.zaap[0]},${e.zaap[1]}] puis ${e.marche} carte${e.marche > 1 ? "s" : ""} · entrée [${e.entree[0]},${e.entree[1]}]`;
    else d.textContent = ` · entrée [${e.entree[0]},${e.entree[1]}]`;
    li.appendChild(d);
    if (e.entree) {
      li.title = "Copier /travel vers l'entrée";
      li.addEventListener("click", () => copier(e.entree[0], e.entree[1], e.nom));
    }
    const x = document.createElement("button");
    x.className = "lien soiree-retirer";
    x.textContent = "✕";
    x.title = "Retirer de la soirée";
    x.addEventListener("click", (ev) => { ev.stopPropagation(); basculer(e.id, e.nom); });
    li.appendChild(x);
    return li;
  }

  async function afficher() {
    const l = lire();
    const n = ++numero;
    el("soiree").hidden = !l.length;
    el("soiree-compte").textContent = `(${l.length}/3)`;
    const ol = el("soiree-liste");
    if (!l.length) { ol.innerHTML = ""; return; }
    // Liste tout de suite, ordre calculé ensuite.
    ol.innerHTML = "";
    l.forEach((d, i) => ol.appendChild(ligne({ id: d.id, nom: d.nom }, i)));
    let depart = null;
    try {
      const p = await invoke("position_actuelle", {});
      if (p && Number.isFinite(p.x) && (p.monde || 1) === 1) depart = [p.x, p.y];
    } catch (_) {}
    try {
      const etapes = await invoke("parcours_soiree", { ids: l.map((d) => d.id), depart });
      if (n !== numero) return;
      ol.innerHTML = "";
      etapes.forEach((e, i) => ol.appendChild(ligne(e, i)));
    } catch (_) {}
  }

  el("soiree-vider").addEventListener("click", () => { ecrire([]); afficher(); });
  window.__soiree = { contient, basculer, afficher };
  afficher();
})();
