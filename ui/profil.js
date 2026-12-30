(() => {
  const $ = id => document.getElementById("profil-" + id);
  const call = (cmd, args) => window.__TAURI__.core.invoke("profil_" + cmd, args);
  const limit = 16 * 1024 * 1024;
  const fixed = new Set(["metiers","metier-serveur","metier-lot","metier-prix-v1","fm-etat",
    "carnet-farm","soiree-donjons","quete-reponses","quetes_recentes","minuteurs-recents",
    "couleurs-quetes","donjon-strategies","prix-hdv"]);
  const allowed = k => fixed.has(k) ||
    /^(plan-v1|metier-stock|metier-dates|metier-prix-v1|fm-observations|monde-objectif|signalement)\/.+/.test(k) ||
    /^(milice-|camp-vulkania-).+/.test(k) || k.startsWith('["lieux-v1",');
  const record = v => v !== null && typeof v === "object" && !Array.isArray(v);
  function check(ok, msg) { if (!ok) throw Error(msg || "Contenu du profil invalide."); }
  function safe(v, depth = 0) {
    check(depth < 48);
    if (typeof v === "number") check(Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v)));
    if (typeof v === "string") check(!/<[!/a-z]/i.test(v), "Contenu HTML refusé dans le profil.");
    if (!v || typeof v !== "object") return;
    for (const [k, child] of Object.entries(v)) {
      check(!["__proto__","prototype","constructor"].includes(k) && !k.includes("<"));
      safe(child,depth+1);
    }
  }
  function validate(p) {
    check(p?.format === "Kompagnon" && p.version === 1, "Version de profil incompatible.");
    check(record(p.reglages) && Array.isArray(p.reglages.persos) && record(p.outils) && record(p.fichiers));
    safe(p.reglages);
    safe(p.fichiers);
    for (const [key,raw] of Object.entries(p.outils)) {
      check(allowed(key) && typeof raw === "string" && !key.includes("<"), "Clé d’outil incompatible.");
      if (key === "metier-serveur") { safe(raw); continue; }
      const v = JSON.parse(raw);
      safe(v);
      if (key.startsWith("plan-v1/")) check(record(v) && Array.isArray(v.ids) && v.ids.every(Number.isSafeInteger)
        && Array.isArray(v.order) && v.order.every(x => typeof x === "string"), "Parcours invalide.");
      if (key.startsWith('["lieux-v1",') || key.startsWith("fm-observations/") ||
          ["soiree-donjons","quetes_recentes","minuteurs-recents"].includes(key)) check(Array.isArray(v));
      if (/^(metier-stock|metier-prix-v1|metier-dates|metiers|fm-etat|carnet-farm|quete-reponses)/.test(key)) check(record(v));
    }
    const prog = p.fichiers["progression.json"];
    check(record(prog));
    for (const s of Object.values(prog)) {
      check(record(s) && ["faits","historique","terminees"].every(k => s[k] == null || Array.isArray(s[k])));
      if (s.quete) check(typeof s.quete.nom === "string" && Number.isSafeInteger(s.quete.id));
    }
    const pl = p.fichiers["pl.json"];
    if (pl) {
      check(pl.session == null || record(pl.session));
      for (const k of ["archives","suivis"]) if (pl[k]!=null) check(Array.isArray(pl[k]) && pl[k].every(record));
      if (pl.runs != null) check(record(pl.runs) && Object.values(pl.runs).every(Array.isArray));
    }
    const tasks = p.fichiers["checklist.json"]?.taches;
    check(tasks == null || (Array.isArray(tasks) && tasks.every(record)));
    return p;
  }
  function collect() {
    const keys = Object.keys(localStorage).filter(allowed).sort();
    return Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]));
  }
  function replace(data) {
    for (const k of Object.keys(collect())) if (!Object.hasOwn(data,k)) localStorage.removeItem(k);
    for (const [k,v] of Object.entries(data)) localStorage.setItem(k,v);
  }
  const names = p => [...new Set([...p.reglages.persos.map(x=>x.nom),
    ...Object.keys(p.fichiers["progression.json"]),...Object.keys(p.outils).filter(k=>k.startsWith("plan-v1/")).map(k=>k.slice(8))])];
  const snapshot = async () => validate(await call("lire",{outils:collect()}));
  let report = "";
  async function diagnostic() {
    report = "";
    $("copy").disabled = true;
    $("bilan").textContent="Lecture locale…";
    try {
      const r=await call("bilan");
      const maj=majEnCours ? "en cours" : majProposee ? "version proposée" : "aucune proposition affichée";
      report = ["Kompagnon " + r.version + " · Mise à jour " + maj,
        "Fichiers lisibles • " + r.normaux + " · Secours utilisés • " + r.secours + " · Erreurs • " + r.erreurs,
        "Sauvegardes avant mise à jour • " + (r.copies ?? "indisponibles"),
        "Les fichiers jamais créés ne comptent pas comme des erreurs."].join("\n");
      $("bilan").textContent=report;
      $("copy").disabled=false;
    } catch { $("bilan").textContent="Diagnostic indisponible."; }
  }
  $("diag").ontoggle=()=>{if ($("diag").open) diagnostic();};
  $("refresh").onclick=diagnostic;
  $("copy").onclick=async()=>{
    if(!report)return;
    try{ await window.__TAURI__.core.invoke("copier",{texte:report}); $("status").textContent="Résumé copié."; }
    catch { $("status").textContent="Copie impossible. Sélectionne le résumé."; }
  };
  let pending, busy=false;
  async function run(fn) {
    if (busy) return;
    busy = true;
    const buttons = document.querySelectorAll("#profil-panel button,#profil-panel input");
    buttons.forEach(b => b.disabled=true);
    $("status").textContent="Vérification en cours…";
    try { await fn(); }
    catch (e) { $("status").textContent=e instanceof SyntaxError ? "Fichier JSON illisible ou tronqué." : String(e.message || e); }
    finally { busy=false; buttons.forEach(b=>b.disabled=false); $("copy").disabled=!report; }
  }
  function cancel() {
    pending=null;
    $("preview").hidden=true;
    $("file").value="";
    $("status").textContent="";
  }
  $("export").onclick = () => run(async () => {
    cancel();
    const profil = await snapshot();
    const path = await call("exporter",{profil,secours:false});
    $("status").textContent="Profil enregistré dans " + path;
  });
  $("choose").onclick = () => { cancel(); $("file").click(); };
  $("cancel").onclick = cancel;
  $("file").onchange = () => run(async () => {
    const file = $("file").files[0];
    cancel();
    if (!file) return;
    check(file.size <= limit, "Fichier supérieur à 16 Mio.");
    const profil = validate(JSON.parse(await file.text()));
    await call("verifier",{profil});
    const avant = await snapshot();
    const incoming = names(profil), previous = names(avant);
    const overlap = previous.filter(n=>incoming.some(m=>m.toLowerCase()===n.toLowerCase()));
    $("summary").textContent = [
      "Personnages du fichier • " + (incoming.join(", ") || "Aucun"),
      "Personnages actuels • " + (previous.join(", ") || "Aucun"),
      "Noms communs • " + (overlap.join(", ") || "Aucun"),
      "Données des outils • " + Object.keys(profil.outils).length + " entrées",
      "Remplacement complet des catégories transférées, y compris les données absentes du fichier. Les réglages non enregistrés seront perdus. Une copie de secours sera créée dans Téléchargements."
    ].join("\n");
    pending={avant,profil};
    $("preview").hidden=false;
    $("status").textContent="Aperçu uniquement. N’importe que ton propre fichier, hors combat.";
  });
  $("apply").onclick = () => run(async () => {
    if (!pending) return;
    check(!majEnCours && !minuterieMajAuto, "Attends la fin de la mise à jour.");
    const {avant,profil}=pending;
    const before = collect();
    const same = () => Object.keys(before).length===Object.keys(avant.outils).length &&
      Object.keys(before).every(k=>before[k]===avant.outils[k]);
    check(same(),"Les outils ont changé. Recommence l’aperçu.");
    const path=await call("exporter",{profil:avant,secours:true});
    check(JSON.stringify(collect())===JSON.stringify(before),"Les outils ont changé. Recommence l’aperçu.");
    try {
      replace(profil.outils);
      await call("importer",{avant,profil});
      $("status").textContent="Profil restauré. Redémarrage de Kompagnon…";
      $("preview").hidden=true;
      pending=null;
    } catch (e) {
      try { replace(before); }
      catch { throw Error("Restauration des outils incomplète. Copie de secours • "+path); }
      throw Error("Import interrompu. "+(e.message||e)+" · Copie de secours • "+path);
    }
  });
})();
