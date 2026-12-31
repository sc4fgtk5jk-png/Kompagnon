// Les identifiants graphiques diffèrent des identifiants des monstres.
(() => {
  const {portraits, liens} = window.catalogueDonjons;
  function add(parent, tag, text, cls) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = text;
    parent.append(node);
    return node;
  }
  window.portraitMonstre = (parent, m, taille = "mini") => {
    const gfx = /^https:\/\/api\.dofusdb\.fr\/img\/monsters\/([1-9]\d*)\.png$/.exec(m.image || "")?.[1] || portraits[m.id];
    if (!gfx) return;
    const img = document.createElement("img");
    img.alt = "";
    img.className = "portrait-m " + taille;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.onerror = () => img.remove();
    img.src = "https://api.dofusdb.fr/img/monsters/" + gfx + ".png";
    parent.prepend(img);
  };

  window.quetesDuDonjon = (parent, id) => {
    const rows = Object.entries(liens[id] || {});
    if (!rows.length) return;
    const panel = add(parent,"details","","df-liees");
    add(panel,"summary","Quêtes liées · " + rows.length);
    add(panel,"p","D’après les objectifs DofusDB. Certains ont plusieurs lieux possibles. Le suivi vient de tes cases du guide.","aide");
    const toolbar = add(panel,"div","","dj-raccourcis");
    const select = add(toolbar,"select","");
    select.setAttribute("aria-label","Personnage du guide");
    const reload = add(toolbar,"button","Actualiser");
    const output = add(panel,"div","");
    let progress = {};
    function paint() {
      output.replaceChildren();
      const p = progress[select.value];
      const done = new Set(p?.terminees || []), checked = new Set(p?.faits || []);
      const items = rows.map(([key,q]) => {
        const remaining = q.objectifs.filter(([oid]) => !checked.has(oid));
        const status = done.has(+key) ? "Terminée" : !remaining.length ? "Objectifs liés cochés" :
          !p ? "Suivi inconnu" : p.quete?.id === +key ? "Suivie" : "À vérifier";
        return {q, status, remaining, rank: done.has(+key) ? 3 : !remaining.length ? 2 : p?.quete?.id === +key ? 0 : 1};
      }).sort((a,b) => a.rank-b.rank || a.q.nom.localeCompare(b.q.nom,"fr"));
      for (const {q,status,remaining,rank} of items) {
        const line = add(output,"div","","dj-quete");
        add(line,"b",q.nom);
        add(line,"small",status + (rank < 2 ? " · Étape " + remaining[0][1] + (remaining[0][2]>1 ? " · Plusieurs lieux" : "") : ""));
      }
    }
    async function read() {
      reload.disabled = true;
      const previous = select.value;
      try {
        progress = await invoke("lire_progression") || {};
        const names = new Set([...(config.persos || []).map(p=>p.nom).filter(Boolean), ...Object.keys(progress)]);
        select.replaceChildren();
        if (!names.size) names.add("Sans perso");
        for (const name of names) select.add(new Option(name,name));
        if (names.has(previous)) select.value = previous;
        paint();
      } catch {
        select.replaceChildren();
        output.textContent = "Suivi indisponible. Réessaie avec Actualiser.";
      } finally { reload.disabled = false; }
    }
    select.onchange = paint;
    reload.onclick = read;
    panel.ontoggle = () => { if (panel.open) read(); };
  };
})();
