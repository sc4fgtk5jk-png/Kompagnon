// Compositions locales. Seul un clic explicite peut modifier la sélection en jeu.
(() => {
  const key = "formations-v1";
  const validText = s => typeof s === "string" && s.trim() === s && s.length > 0 && s.length <= 100 && !s.includes("<");
  const valid = rows => Array.isArray(rows) && rows.length <= 50 &&
    rows.every(r => r && validText(r.nom) && Array.isArray(r.membres) && r.membres.length > 0 &&
      r.membres.every(validText) && new Set(r.membres).size === r.membres.length) &&
    new Set(rows.map(r => r.nom.toLowerCase())).size === rows.length;
  window.formationsValides = valid;
  const panel = document.getElementById("formations");
  if (!panel) return;
  const field = id => document.getElementById("formation-"+id);
  const select = field("liste"), name = field("nom"), members = field("membres"), status = field("etat");
  let rows = [], undo = null, busy = false;
  const note = text => { status.textContent = text; };
  const names = list => list.filter(p=>p.nom && p.actif!==false).map(p=>p.nom);
  const stamp = list => JSON.stringify(list.map(p=>[p.nom,p.actif!==false]));
  function show(row) {
    members.replaceChildren();
    const available = config.persos.filter(p=>p.nom);
    const marked = new Set(row ? row.membres : names(available));
    const all = new Set([...marked,...available.map(p=>p.nom)]);
    for (const nom of all) {
      const label = document.createElement("label"), box = document.createElement("input");
      box.type = "checkbox";
      box.value = nom;
      box.checked = marked.has(nom);
      label.append(box, nom, available.some(p=>p.nom===nom) ? "" : " (inconnu)");
      const line=document.createElement("div");
      const up=document.createElement("button");
      up.textContent="↑";
      up.title="Monter "+nom;
      up.setAttribute("aria-label",up.title);
      up.onclick=()=>{
        if (!line.previousElementSibling) return;
        members.insertBefore(line,line.previousElementSibling);
        members.onchange();
        up.focus();
      };
      line.append(label,up);
      members.append(line);
    }
    name.value = row?.nom || "";
    field("supprimer").disabled = !row;
    field("activer").disabled = !row;
    field("annuler").hidden = !undo;
    note(all.size ? "" : "Connecte un personnage pour créer ta première équipe.");
  }
  function refresh(index = -1) {
    select.replaceChildren(new Option("Nouvelle équipe","-1"));
    rows.forEach((r,i)=>select.add(new Option(r.nom+" · "+r.membres.length,String(i))));
    select.value = String(index);
    show(rows[index]);
  }
  function save(next,index) {
    if (!valid(next)) return note("Choisis un nom unique et au moins un personnage. Maximum de 50 équipes.");
    try { localStorage.setItem(key,JSON.stringify(next)); }
    catch { return note("Stockage indisponible. Aucune modification enregistrée."); }
    rows = next;
    refresh(index);
    note(index<0 ? "Équipe supprimée de la liste." : "Composition sauvegardée. L’équipe en jeu reste inchangée.");
  }
  panel.ontoggle = () => {
    if (!panel.open) { field("actions").disabled = true; return; }
    if (busy) return;
    try {
      const data = JSON.parse(localStorage.getItem(key) || "[]");
      if (!valid(data)) throw Error();
      rows = data;
      field("actions").disabled = false;
      refresh();
    } catch { field("actions").disabled = true; note("Compositions illisibles. Données conservées."); }
  };
  select.onchange = () => show(rows[+select.value]);
  members.onchange = name.oninput = () => {
    field("activer").disabled = true;
    note("Sauvegarde tes modifications avant activation.");
  };
  field("sauver").onclick = () => {
    const next = rows.slice();
    const i = +select.value < 0 ? rows.length : +select.value;
    next[i] = {nom:name.value.trim(),membres:[...members.querySelectorAll("input:checked")].map(b=>b.value)};
    save(next,i);
  };
  field("supprimer").onclick = () => {
    const i = +select.value;
    if (rows[i] && confirm("Supprimer la composition « "+rows[i].nom+" » de la liste ?")) save(rows.filter((_,j)=>j!==i),-1);
  };
  async function apply(row, reverting) {
    if (busy || !row) return;
    busy = true;
    field("actions").disabled = true;
    try {
      const current = await invoke("lire_config");
      const list = current.persos;
      if (stamp(list)!==stamp(config.persos) || (current.chef_fin||"")!==document.getElementById("chef-fin").value ||
          list.some((p,i)=>["raccourci","initiative","couleur"].some(k=>p[k]!==config.persos[i][k]))) {
        return note("L’équipe a changé. Enregistre tes réglages ou actualise avant de continuer.");
      }
      const active = new Set(row.membres);
      const known = new Map(list.map(p=>[p.nom,p]));
      if (known.size!==list.length || row.membres.some(n=>!known.has(n))) return note("Personnage inconnu ou en double. Vérifie la composition.");
      if (current.chef_fin && !active.has(current.chef_fin)) return note("Le chef "+current.chef_fin+" est absent. Ajoute-le ou modifie manuellement le retour au chef dans Pendant le combat.");
      const order = reverting ? row.ordre : row.membres;
      const next = [...new Set([...order,...known.keys()])].filter(n=>known.has(n)).map(n=>({...known.get(n),actif:active.has(n)}));
      if (stamp(next)===stamp(list)) return note("Cette composition est déjà active.");
      if (reverting && stamp(list)!==row.apres) return note("L’ordre ou les membres ont changé depuis l’activation. Annulation suspendue.");
      const backup = {membres:names(list),ordre:list.map(p=>p.nom),apres:stamp(next)};
      await invoke("enregistrer_config",{config:{...current,persos:next}});
      undo = reverting ? null : backup;
      config.persos = next;
      tout_afficher();
      field("annuler").hidden = !undo;
      if (reverting) refresh();
      note(reverting ? "Composition précédente restaurée." : "Équipe activée · "+row.nom);
    } catch(e) { note("Activation non confirmée. Actualise l’équipe pour vérifier. "+String(e)); }
    finally { busy = false; field("actions").disabled = !panel.open; }
  }
  field("activer").onclick = () => apply(rows[+select.value],false);
  field("annuler").onclick = () => apply(undo,true);
})();
