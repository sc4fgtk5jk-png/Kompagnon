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
    const ids = Array.isArray(data.ids) ? [...new Set(data.ids.filter(Number.isSafeInteger))] : [];
    return {
      ids,
      level: validLevel(data.level) ? data.level : null,
      accepted: Array.isArray(data.accepted) ? data.accepted.filter(id => ids.includes(id)) : [],
      order: Array.isArray(data.order) ? data.order.filter(x => typeof x === "string") : [],
      byZone: data.byZone === true,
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
      const rows = await invoke("chercher_quetes", { texte,english:questEnglish() });
      if (token !== search) return;
      const ids = read(cle()).ids;
      for (const q of rows.filter(q => !ids.includes(q.id)).slice(0, 10))
        results.append(button("+ " + questField(q), () => add(q.id)));
      if (!results.childElementCount) results.textContent = "Aucune autre quête trouvée.";
    } catch { if (token === search) results.textContent = "Recherche indisponible. Réessaie."; }
  };

  // Le fond décrit uniquement les cases extérieures du Monde des Douze.
  // Une seule lecture par fenêtre, avec retour au tri de proximité hors ligne.
  let zoneIndex, loadingZones, retryAfter = 0;
  function zones() {
    if (zoneIndex || Date.now() < retryAfter) return Promise.resolve(zoneIndex);
    loadingZones ||= invoke("carte_fond", { forcer: false }).then(f => {
      const index = new Map();
      for (const [x, y, id] of f.cartes || []) {
        const name = f.zones?.[id]?.[0];
        if (name) index.set([1, x, y].join("/"), { id, name });
      }
      if (!index.size) throw Error("Fond vide");
      return zoneIndex = index;
    }).catch(() => { retryAfter = Date.now() + 60000; })
      .finally(() => { loadingZones = null; });
    return loadingZones;
  }

  const level = $("plan-level");
  const validLevel = n => Number.isInteger(n) && n >= 1 && n <= 200;
  $("plan-level-form").onsubmit = e => {
    e.preventDefault();
    if (level.value && !validLevel(level.valueAsNumber)) return;
    change(d => { d.level = level.valueAsNumber || null; });
  };

  function checkAccess(q, s, data) {
    const p = q.prerequis || {};
    const done = new Set(s.terminees || []);
    const missing = (p.quetes || []).filter(id => !done.has(id));
    const groups = (p.au_choix || []).filter(g => g.length && !g.some(id => done.has(id)));
    const reasons = [];
    const tooLow = p.niveau > 0 && data.level && data.level < p.niveau;
    if (tooLow) return { blocked: true, confirmed: data.accepted.includes(q.id), note: "Niveau " + p.niveau + " requis · niveau indiqué " + data.level };
    if (data.accepted.includes(q.id)) return { confirmed: true };
    if (p.niveau > 0 && !data.level) reasons.push("Niveau " + p.niveau + " requis · indique ton niveau");
    if (missing.length) reasons.push("Prérequis non cochés dans le guide");
    if (groups.length) reasons.push("Une quête requise par groupe");
    if (q.objets?.length) reasons.push("Objets de départ à vérifier dans le guide");
    if (q.acces_a_confirmer) reasons.push("Autres conditions à vérifier en jeu");
    return reasons.length ? { blocked: true, note: (questEnglish()?reasons.map(x=>window.translateControl(x)):reasons).join(" · "), missing, groups, canConfirm: true } : {};
  }

  // Les noms sont facultatifs. Ne jamais bloquer la carte sur une requête de libellés.
  const titles = new Map();
  function prerequisites(rows, current) {
    const nodes = [];
    for (const row of rows) {
      if (!row.requirements) continue;
      for (const ids of [row.missing, ...row.groups]) {
        if (!ids.length) continue;
        const line = el("small", "plan-access");
        row.requirements.append(line);
        nodes.push({line,ids,choice:ids !== row.missing});
      }
    }
    function render() {
      for (const {line,ids,choice} of nodes) {
        line.textContent = (questEnglish()?(choice?"Choose one • ":"Required • "):(choice ? "Au choix • " : "À terminer • ")) +
          ids.map(id => questField(titles.get(id)) || questField(quetes[id]) || "Quête " + id).join(choice ? (questEnglish()?" or ":" ou ") : ", ");
      }
    }
    render();
    const ids = [...new Set(nodes.flatMap(n=>n.ids))].filter(id=>!titles.has(id) && !quetes[id]).slice(0,100);
    if (!ids.length || !panel.open) return;
    invoke("resumes_quetes",{ids}).then(infos=>{
      for (const info of infos) if (info.nom) titles.set(info.id,info);
      if (current()) render();
    }).catch(()=>{});
  }

  function next(q, s, name) {
    if (s.terminees?.includes(q.id)) return { note: "Terminée" };
    // Une étape consultée plus loin dans le guide ne valide pas les précédentes.
    const state = { ...s, etape: 0 };
    const target = cibleDe(q, state, name);
    let index = target ? target.etape - 1 : state.etape;
    // Si la première étape est déjà cochée, expliquer le blocage de la suivante.
    while (!target && index + 1 < q.etapes.length) {
      const step = etapePourSuivi(q, state, index);
      if (step.attenteLired || step.objectifs.some(o => !s.faits?.includes(o.id))) break;
      index++;
    }
    const stepData = etapePourSuivi(q, state, index);

    const group = window.parcoursGroupes?.[q.id];
    if (stepData?.objectifs.some(o => group?.ids.includes(o.id) && !s.faits?.includes(o.id)))
      return { note: "Parcours collectif à cocher dans le guide", index };
    const obj = stepData?.objectifs.find(o => target ? o.id === target.id : !s.faits?.includes(o.id));
    if (obj?.via_temple) return { note: obj.indice || "Passer par le temple de classe", index };
    if (!target && obj?.milice) return { note: "Choisis ta milice dans le guide", index };
    if (!target && obj?.camp) return { note: "Choisis ton camp dans le guide", index };
    if (obj?.variable) return { note: obj.indice || "Destination variable", index };
    if (!target) {
      const remaining = q.etapes.slice(index).some((_, offset) => {
        const step = etapePourSuivi(q, state, index + offset);
        return step.attenteLired || step.objectifs.some(o => !s.faits?.includes(o.id));
      });
      return { note: remaining ? "Étape à vérifier dans le guide" : "Tous les objectifs sont cochés", index };
    }
    if (!Number.isSafeInteger(target.monde) || target.monde <= 0)
      return { note: "Monde à confirmer", index };
    const access = obj?.origine === "acces" ? obj.indice || "Le repère indique une entrée." :
      q.acces?.[0] === target.x && q.acces[1] === target.y ? q.aide : null;
    return { target, index, access };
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
        const priority = p => p.monde !== current.monde ? 2 :
          data.byZone && current.zone && current.zone.id !== p.zone?.id ? 1 : 0;
        remaining.sort((a, b) => priority(a) - priority(b) || distance(a) - distance(b));
      }
      current = remaining.shift();
      ordered.push(current);
    }
    return ordered;
  }

  async function refresh() {
    const name = cle(), token = ++generation, data = read(name);
    if (owner !== name || document.activeElement !== level || !level.value) level.value = data.level ?? "";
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
        const s = suivi() || {};
        const gate = s.terminees?.includes(id) ? {} : checkAccess(q, s, data);
        if (gate.blocked) { pending.push({ q, id, ...gate }); return; }
        const { target, index, note, access } = next(q, s, name);
        const row = { q, id, index, note, target, access, ...gate };
        if (!target) { pending.push(row); return; }
        const key = pointKey(target);
        if (!points.has(key)) points.set(key, { key, ...target, world: worlds.get(target.monde) || "Monde " + target.monde, rows: [] });
        points.get(key).rows.push(row);
      });
    }
    const hasSurface = [...points.values()].some(p => p.monde === 1);
    if (hasSurface && (data.byZone || panel.open)) {
      const index = await zones();
      if (!current()) return;
      for (const p of points.values()) p.zone = index?.get(p.key);
    }
    const stops = orderStops([...points.values()].filter(p => !skip.has(p.key)), data);
    const pins = stops.map(({ x, y, monde, rows }) => ({ x, y, monde, label: rows.map(r => questField(r.q)).join(" · ") }));
    const payload = pins.length ? { name, pins } : null;
    ecrireLocal("carte-plan-v1", payload);
    list.replaceChildren();
    status.textContent = data.ids.length ? data.ids.length + (data.ids.length > 1 ? " quêtes" : " quête") + " · " + stops.length + (stops.length > 1 ? " arrêts" : " arrêt") :
      "Ajoute une quête en cours. Seule sa prochaine cible connue sera proposée.";
    const rowNode = row => {
      const line = el("div", "plan-row");
      const title = questField(row.q) || (questEnglish()?"Quest ":"Quête ") + row.id;
      const text = el("div");
      text.append(el("strong", "", title), el("small", "", row.note || questField(row.target,"texte")));
      if (row.access) text.append(el("small", "plan-access", row.access));
      if (row.missing) row.requirements = text;
      if (row.canConfirm || row.confirmed) {
        const label = row.confirmed ? "Annuler la confirmation" : "Déjà acceptée en jeu";
        text.append(button(label, () => current() && change(d => {
          d.accepted = row.confirmed ? d.accepted.filter(id => id !== row.id) : [...d.accepted,row.id];
        }),label + " · " + title));
      }
      line.append(text);
      if (row.q && row.note !== "Terminée") line.append(button("Guide", async () => {
        if (!current()) return;
        panel.close();
        const s = suiviComplet();
        if (s.quete?.id === row.id && (row.blocked || row.index === s.etape)) { afficher(); return; }
        if (s.quete && s.quete.id !== row.id) {
          s.historique.push({ quete: s.quete, etape: s.etape || 0 });
          s.historique = s.historique.slice(-20);
        }
        s.quete = { id: row.id, nom: row.q.nom };
        s.etape = row.index ?? 0;
        await sauver();
        afficher();
      }, "Ouvrir " + title + " dans le guide"));
      line.append(button("×", () => current() && change(d => {
        d.ids = d.ids.filter(id => id !== row.id);
        d.accepted = d.accepted.filter(id => id !== row.id);
        d.order = []; d.start = "";
      }), "Retirer " + title + " du parcours"));
      return line;
    };
    if (stops.length) {
      if (hasSurface) {
        const modes = el("div", "plan-tools");
        for (const [label, enabled] of [["Proximité", false], ["Par zone", true]]) {
          const b = button(label, () => change(d => { d.byZone = enabled; d.order = []; }));
          b.setAttribute("aria-pressed", String(!data.order.length && enabled === data.byZone));
          modes.append(b);
        }
        list.append(modes);
      }
      const help = data.order.length ? "Ordre manuel. Choisis un mode pour recalculer." :
        data.byZone && hasSurface ? (zoneIndex ? "Priorité à la même zone dans le Monde des Douze." :
        "Zones indisponibles. Tri par proximité pour le moment.") : "Tri par proximité dans chaque monde.";
      list.append(el("small", "", help + " Obstacles et transports non pris en compte."));
    }
    stops.forEach((p, i) => {
      const card = el("section"), head = el("div", "plan-tools");
      head.append(el("b", "", (i + 1) + " · " + p.world),
        button("[" + p.x + "," + p.y + "]", () => copierTrajetObjectif(p.x, p.y), "Copier /travel " + p.x + "," + p.y));
      card.append(head);
      if (p.zone) card.append(el("div", "plan-zone", p.zone.name));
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
    const blocked = pending.filter(r=>r.blocked);
    if (blocked.length) {
      list.append(el("h3", "", "Accès à vérifier · " + blocked.length),
        el("small", "", "Confirme uniquement les quêtes déjà acceptées par ce personnage en jeu. Cela ne coche aucun objectif."));
      blocked.forEach(r=>list.append(rowNode(r)));
      prerequisites(blocked, current);
    }
    const other = pending.filter(r=>!r.blocked);
    if (other.length) {
      list.append(el("h3", "", "Hors parcours"));
      other.forEach(r => list.append(rowNode(r)));
    }
  }
  window.actualiserPlan = refresh;
  open.onclick = () => { panel.showModal(); refresh(); };
  // Signal unique, même si le guide finit de démarrer après le clic.
  function resumeFromHome(){
    try{
      const stamp=localStorage.getItem("accueil-plan");
      if(!stamp)return;
      localStorage.removeItem("accueil-plan");
      const age=Date.now()-Number(stamp);
      if(age>=0 && age<15000 && !panel.open)open.click();
    }catch{ /* Le bouton Parcours reste disponible. */ }
  }
  window.addEventListener("storage",e=>{if(e.key==="accueil-plan")resumeFromHome();});
  if(document.readyState==="complete")resumeFromHome();
  else window.addEventListener("load",resumeFromHome,{once:true});
  $("plan-close").onclick = () => panel.close();
})();
