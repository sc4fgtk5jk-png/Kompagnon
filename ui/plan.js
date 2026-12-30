/* Le plan ne valide rien. Le guide reste seul responsable des cases et des étapes. */
(() => {
  const panel = $("plan"), open = $("plan-open"), list = $("plan-list");
  const input = $("plan-query"), results = $("plan-results"), status = $("plan-status");
  const ignored = new Map();
  let generation = 0, search = 0, names, owner;
  const key = name => "plan-v1/" + name;
  const pointKey = p => [p.monde, p.x, p.y].join("/");
  function read(name) {
    const data = lireLocal(key(name), {});
    return {
      ids: Array.isArray(data.ids) ? [...new Set(data.ids.filter(Number.isSafeInteger))] : [],
      order: Array.isArray(data.order) ? data.order.filter(x => typeof x === "string") : [],
      start: typeof data.start === "string" ? data.start : ""
    };
  }
  function change(fn) {
    if (owner !== cle()) return;
    const data = read(owner);
    fn(data);
    try { localStorage.setItem(key(owner), JSON.stringify(data)); }
    catch { status.textContent = "Enregistrement impossible. Vérifie le stockage local."; return; }
    refresh();
  }
  function button(label, fn, title = label) {
    const b = el("button", "", label);
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.onclick = fn;
    return b;
  }
  function add(id) {
    input.value = "";
    results.replaceChildren();
    ++search;
    change(d => { if (!d.ids.includes(id)) d.ids.push(id); });
  }
  input.oninput = async () => {
    const token = ++search, texte = input.value.trim();
    results.replaceChildren();
    if (texte.length < 2) return;
    await new Promise(resolve => setTimeout(resolve, 220));
    if (token !== search) return;
    try {
      const rows = await invoke("chercher_quetes", { texte });
      if (token !== search) return;
      const ids = read(cle()).ids;
      for (const q of rows.filter(q => !ids.includes(q.id)).slice(0, 10))
        results.append(button("+ " + q.nom, () => add(q.id)));
      if (!results.childElementCount) results.textContent = "Aucune autre quête trouvée.";
    } catch { if (token === search) results.textContent = "Recherche indisponible. Réessaie."; }
  };

  function next(q, s, name) {
    if (s.terminees?.includes(q.id)) return { note: "Terminée" };
    const active = s.quete?.id === q.id;
    const saved = s.historique?.slice().reverse().find(h => h.quete?.id === q.id);
    const step = active ? s.etape : saved?.etape;
    const state = { ...s, etape: Math.max(0, step || 0) };
    const target = cibleDe(q, state, name);
    const index = target ? target.etape - 1 : state.etape;
    const stepData = etapePourSuivi(q, state, index);
    if (target && stepData?.objectifs.find(o => o.id === target.id)?.variable) return { note: "Destination variable", index };
    const group = window.parcoursGroupes?.[q.id];
    if (stepData?.objectifs.some(o => group?.ids.includes(o.id) && !s.faits?.includes(o.id)))
      return { note: "Parcours collectif à cocher dans le guide", index };
    if (!target) {
      const remaining = q.etapes.slice(index).some((_, offset) => {
        const step = etapePourSuivi(q, state, index + offset);
        return step.attenteLired || step.objectifs.some(o => !s.faits?.includes(o.id));
      });
      return { note: remaining ? "Étape à vérifier dans le guide" : "Tous les objectifs sont cochés", index };
    }
    if (!Number.isSafeInteger(target.monde) || target.monde <= 0)
      return { note: "Monde à confirmer", index };
    return { target, index };
  }

  function orderStops(points, data) {
    const remaining = [...points], ordered = [];
    let current = remaining.find(p => p.key === data.start);
    for (const id of data.order) {
      const i = remaining.findIndex(p => p.key === id);
      if (i !== -1) ordered.push(remaining.splice(i, 1)[0]);
    }
    current = ordered.at(-1) || current;
    while (remaining.length) {
      if (current) {
        const distance = p => p.monde !== current.monde ? Infinity :
          Math.abs(current.x - p.x) + Math.abs(current.y - p.y);
        remaining.sort((a, b) => distance(a) - distance(b));
      }
      current = remaining.shift();
      ordered.push(current);
    }
    return ordered;
  }

  async function refresh() {
    const name = cle(), token = ++generation, data = read(name);
    if (owner !== name) {
      owner = name;
      ecrireLocal("carte-plan-v1", null);
      ++search;
      input.value = "";
      results.replaceChildren();
      list.replaceChildren();
    }
    open.textContent = "Parcours" + (data.ids.length ? " · " + data.ids.length : "");
    $("plan-who").textContent = name;
    const active = suivi()?.quete;
    $("plan-add").hidden = !active || data.ids.includes(active.id);
    $("plan-add").onclick = () => { if (active && name === cle()) add(active.id); };
    if (!ignored.has(name)) ignored.set(name, new Set());
    const skip = ignored.get(name);
    const current = () => token === generation && name === cle();
    const points = new Map(), pending = [];
    if (data.ids.length) {
      status.textContent = "Préparation du parcours…";
      names ||= invoke("mondes_liste").then(r => new Map(r.mondes.map(m => [m.id, m.nom]))).catch(() => new Map());
      const quests = await Promise.all(data.ids.map(id => chargerQuete(id).catch(() => null)));
      const worlds = await names;
      if (!current()) return;
      quests.forEach((q, i) => {
        const id = data.ids[i];
        if (!q) { pending.push({ id, note: "Chargement impossible" }); return; }
        const { target, index, note } = next(q, suivi() || {}, name);
        const row = { q, id, index, note, target };
        if (!target) { pending.push(row); return; }
        const key = pointKey(target);
        if (!points.has(key)) points.set(key, { key, ...target, world: worlds.get(target.monde) || "Monde " + target.monde, rows: [] });
        points.get(key).rows.push(row);
      });
    }
    const stops = orderStops([...points.values()].filter(p => !skip.has(p.key)), data);
    const pins = stops.map(({ x, y, monde, rows }) => ({ x, y, monde, label: rows.map(r => r.q.nom).join(" · ") }));
    const payload = pins.length ? { name, pins } : null;
    ecrireLocal("carte-plan-v1", payload);
    list.replaceChildren();
    status.textContent = data.ids.length ? data.ids.length + (data.ids.length > 1 ? " quêtes" : " quête") + " · " + stops.length + (stops.length > 1 ? " arrêts" : " arrêt") :
      "Ajoute une quête en cours. Seule sa prochaine cible connue sera proposée.";
    const rowNode = row => {
      const line = el("div", "plan-row");
      const title = row.q?.nom || "Quête " + row.id;
      const text = el("div");
      text.append(el("strong", "", title), el("small", "", row.note || row.target.texte));
      line.append(text);
      if (row.q && row.note !== "Terminée") line.append(button("Guide", async () => {
        if (!current()) return;
        panel.close();
        const s = suiviComplet();
        if (s.quete?.id === row.id && row.index === s.etape) { afficher(); return; }
        if (s.quete && s.quete.id !== row.id) {
          s.historique.push({ quete: s.quete, etape: s.etape || 0 });
          s.historique = s.historique.slice(-20);
        }
        s.quete = { id: row.id, nom: title };
        s.etape = row.index ?? 0;
        await sauver();
        afficher();
      }, "Ouvrir " + title + " dans le guide"));
      line.append(button("×", () => current() && change(d => {
        d.ids = d.ids.filter(id => id !== row.id);
        d.order = []; d.start = "";
      }), "Retirer " + title + " du parcours"));
      return line;
    };
    if (stops.length) list.append(el("small", "", "Proximité par monde, sans calcul des obstacles. Valide chaque objectif dans le guide."));
    stops.forEach((p, i) => {
      const card = el("section"), head = el("div", "plan-tools");
      head.append(el("b", "", (i + 1) + " · " + p.world),
        button("[" + p.x + "," + p.y + "]", () => copierTrajetObjectif(p.x, p.y), "Copier /travel " + p.x + "," + p.y));
      card.append(head);
      for (const row of p.rows) card.append(rowNode(row));
      const tools = el("div", "plan-tools");
      const move = delta => change(d => {
        d.order = stops.map(a => a.key);
        d.order.splice(i + delta, 0, d.order.splice(i, 1)[0]);
      });
      if (i > 0) tools.append(button("↑", () => move(-1), "Monter cet arrêt"));
      if (i + 1 < stops.length) tools.append(button("↓", () => move(1), "Descendre cet arrêt"));
      tools.append(button("Départ", () => change(d => { d.start = p.key; d.order = []; }), "Recalculer depuis cet arrêt"),
        button("Passer", () => { skip.add(p.key); refresh(); }, "Masquer pour cette session"));
      card.append(tools);
      list.append(card);
    });
    if (skip.size) list.append(button("Rétablir les arrêts passés", () => { skip.clear(); refresh(); }));
    if (pending.length) {
      list.append(el("h3", "", "Hors parcours"));
      pending.forEach(r => list.append(rowNode(r)));
    }
  }
  window.actualiserPlan = refresh;
  open.onclick = () => { panel.showModal(); refresh(); };
  $("plan-close").onclick = () => panel.close();
})();
