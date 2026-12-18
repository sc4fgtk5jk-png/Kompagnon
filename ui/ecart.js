// Vue Écart (feuille de route 0.57), onglet Quêtes : où en est chaque perso, et les quêtes
// qu'un perso a terminées mais pas les autres (à rattraper). D'après les quêtes que TU as
// marquées terminées dans le guide : Kompagnon ne lit rien dans le jeu et ne valide rien.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-ecart")) return;
  const { invoke } = window.__TAURI__.core;
  const noms = {}; // id de quête → nom
  let progression = {};
  let empreinte = "";

  const persos = () => Object.keys(progression).filter((p) => p && p !== "Sans perso" && progression[p]);

  function lien(id) {
    const b = document.createElement("button");
    b.className = "lien";
    b.textContent = noms[id] || "Quête " + id;
    b.title = "Ouvrir cette quête dans le guide";
    b.addEventListener("click", async () => {
      try { localStorage.setItem("guide-ouvrir-quete", JSON.stringify({ id, nom: noms[id] || "", t: Date.now() })); } catch (_) {}
      try { await invoke("afficher_guide", { visible: true }); } catch (_) {}
    });
    return b;
  }

  function afficher() {
    const z = $("ecart");
    z.innerHTML = "";
    const liste = persos();
    if (liste.length < 2) {
      z.innerHTML = '<p class="aide">Suis des quêtes dans le guide avec au moins 2 persos : l\'écart entre eux apparaîtra ici.</p>';
      return;
    }
    const faites = {};
    const toutes = new Set();
    for (const p of liste) {
      faites[p] = new Set(progression[p].terminees || []);
      for (const id of faites[p]) toutes.add(id);
    }
    const max = Math.max(...liste.map((p) => faites[p].size));
    for (const p of liste) {
      const s = progression[p];
      const bloc = document.createElement("div");
      bloc.className = "ecart-perso";
      const t = document.createElement("div");
      t.className = "ecart-tete";
      const b = document.createElement("b");
      b.textContent = p;
      t.append(b, ` · ${faites[p].size} quête${faites[p].size > 1 ? "s" : ""} terminée${faites[p].size > 1 ? "s" : ""}`);
      if (faites[p].size === max) t.append(" 🏆");
      if (s.quete && s.quete.id) {
        noms[s.quete.id] = noms[s.quete.id] || s.quete.nom;
        t.append(" · en cours : ");
        t.append(lien(s.quete.id));
        t.append(` (étape ${(s.etape || 0) + 1})`);
      }
      bloc.append(t);
      const manque = [...toutes].filter((id) => !faites[p].has(id));
      if (manque.length) {
        const d = document.createElement("details");
        const sm = document.createElement("summary");
        sm.textContent = `À rattraper : ${manque.length} quête${manque.length > 1 ? "s" : ""} faite${manque.length > 1 ? "s" : ""} par un autre perso`;
        d.append(sm);
        const ul = document.createElement("ul");
        for (const id of manque.slice(0, 60)) {
          const li = document.createElement("li");
          li.append(lien(id));
          const qui = liste.filter((x) => faites[x].has(id));
          li.append(" · faite par " + qui.join(", "));
          ul.append(li);
        }
        d.append(ul);
        bloc.append(d);
      } else bloc.append(Object.assign(document.createElement("div"), { className: "aide", textContent: "À jour : rien à rattraper." }));
      z.append(bloc);
    }
  }

  async function rafraichir() {
    try { progression = (await invoke("lire_progression")) || {}; } catch (_) {}
    const e = JSON.stringify(progression);
    if (e === empreinte) return;
    empreinte = e;
    afficher();
    // Noms des quêtes à rattraper (une seule demande pour celles qu'on ne connaît pas).
    const inconnues = [];
    for (const p of persos()) for (const id of progression[p].terminees || []) if (!noms[id] && !inconnues.includes(id)) inconnues.push(id);
    if (inconnues.length) {
      try {
        for (const r of await invoke("resumes_quetes", { ids: inconnues.slice(0, 200) })) noms[r.id] = r.nom;
        afficher();
      } catch (_) {}
    }
  }
  rafraichir();
  setInterval(rafraichir, 15000);
  window.addEventListener("focus", rafraichir);
  window.__ecart = { rafraichir };
})();
