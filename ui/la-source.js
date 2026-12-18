// Quêtes de La Source et Dofus de la Source (feuille de route 0.57), onglet Quêtes.
// Les 9 quêtes dans l'ordre (chaînées dans le jeu), où en est chaque perso d'après les quêtes
// que TU as marquées terminées dans le guide (Kompagnon ne valide rien à ta place), la prochaine
// à faire, et le succès « Le héraut des siècles » qui donne le Dofus de la Source.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-la-source")) return;
  const { invoke } = window.__TAURI__.core;
  let donnees = null;
  let progression = {};

  function persos() {
    // Les persos qui ont une progression dans le guide (sauf l'entrée sans perso si vide).
    return Object.keys(progression).filter((p) => p && progression[p] && (p !== "Sans perso" || (progression[p].terminees || []).length));
  }

  function afficher() {
    if (!donnees || !donnees.quetes) return;
    const quetes = donnees.quetes;
    const tab = $("source-tableau");
    tab.innerHTML = "";
    const noms = persos();
    const tete = document.createElement("tr");
    tete.append(Object.assign(document.createElement("th"), { textContent: "Quête" }));
    for (const p of noms) tete.append(Object.assign(document.createElement("th"), { textContent: p }));
    tab.append(tete);
    const resume = [];
    for (const p of noms) {
      const t = progression[p].terminees || [];
      const faites = quetes.filter(([id]) => t.includes(id)).length;
      const prochaine = quetes.find(([id]) => !t.includes(id));
      resume.push(p + " : " + faites + "/9" + (faites === 9 ? " ✔ Dofus de la Source" : prochaine ? " · prochaine : " + prochaine[1] : ""));
    }
    quetes.forEach(([id, nom], i) => {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      const b = document.createElement("button");
      b.className = "lien";
      b.textContent = (i + 1) + ". " + nom;
      b.title = "Ouvrir cette quête dans le guide";
      b.addEventListener("click", async () => {
        try { localStorage.setItem("guide-ouvrir-quete", JSON.stringify({ id, nom, t: Date.now() })); } catch (_) {}
        try { await invoke("afficher_guide", { visible: true }); } catch (_) {}
      });
      td.append(b);
      tr.append(td);
      for (const p of noms) {
        const s = progression[p];
        const t = s.terminees || [];
        const c = document.createElement("td");
        c.className = "source-case";
        const enCours = s.quete && s.quete.id === id;
        const prochaine = quetes.find(([q]) => !t.includes(q));
        if (t.includes(id)) { c.textContent = "✔"; c.classList.add("fait"); }
        else if (enCours) { c.textContent = "▶"; c.classList.add("encours"); c.title = "Ouverte dans le guide"; }
        else if (prochaine && prochaine[0] === id) { c.textContent = "◎"; c.classList.add("prochaine"); c.title = "Prochaine à faire"; }
        else c.textContent = "·";
        tr.append(c);
      }
      tab.append(tr);
    });
    $("source-resume").textContent = noms.length ? resume.join(" · ") : "Ouvre une quête de La Source dans le guide avec un perso : sa progression apparaîtra ici.";
    if (donnees.succes) $("source-succes").textContent = "Succès « " + donnees.succes.nom + " » (les 9 quêtes) → " + donnees.succes.recompense[1] + ".";
  }

  async function rafraichir() {
    try { progression = (await invoke("lire_progression")) || {}; } catch (_) {}
    afficher();
  }
  invoke("donjons_la_source").then((v) => { donnees = v; rafraichir(); }).catch(() => {});
  setInterval(rafraichir, 15000);
  window.addEventListener("focus", rafraichir);
  window.__laSource = { rafraichir };
})();
