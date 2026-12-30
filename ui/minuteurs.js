// Section « Minuteurs » de la fenêtre principale.
// Les minuteurs eux-mêmes tournent côté Rust (minuteurs.rs) : ici on les affiche et on les
// pilote. Le temps restant est recalculé chaque seconde à partir de l'heure de fin.
(function () {
  const $ = (id) => document.getElementById(id);
  let liste = [];
  let categorie = "perso";

  // Modèles prêts à l'emploi : un clic remplit le formulaire (durée modifiable).
  const MODELES = [
    { nom: "Enclos", duree: "12h", categorie: "enclos", titre: "Enclos (12 h par défaut, change la durée si besoin)" },
    { nom: "Craft", duree: "1h", categorie: "craft", titre: "Craft / atelier" },
    { nom: "Événement", duree: "30min", categorie: "evenement", titre: "Événement, rendez-vous de guilde…" },
    { nom: "Rappel", duree: "10min", categorie: "rappel", titre: "Petit rappel" },
    { nom: "Donjon", duree: "45min", categorie: "donjon", titre: "Run de donjon : arrête-le à la sortie, le temps réel est gardé dans les archives" },
  ];
  const CLE_RECENTS = "minuteurs-recents";

  function el(tag, classe, texte) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texte !== undefined) e.textContent = texte;
    return e;
  }

  function recents() {
    try { return JSON.parse(localStorage.getItem(CLE_RECENTS)) || []; } catch (_) { return []; }
  }
  function retenirRecent(nom, duree, cat) {
    const autres = recents().filter((r) => !(r.nom === nom && r.duree === duree));
    const l = [{ nom, duree, categorie: cat }, ...autres].slice(0, 4);
    try { localStorage.setItem(CLE_RECENTS, JSON.stringify(l)); } catch (_) {}
  }

  function remplir(m) {
    $("minu-nom").value = m.nom;
    $("minu-duree").value = m.duree;
    categorie = m.categorie || "perso";
    $("minu-nom").focus();
    $("minu-nom").select();
  }

  function apercuDuree(){
    const brut=$("minu-duree").value.trim();
    const secondes=Minuteurs.lireDuree(brut);
    const fin=new Date(Date.now()+secondes*1000);
    $("minu-apercu").textContent=!brut?"":secondes>0 && Number.isFinite(+fin)?
      "Si lancé maintenant · fin le "+fin.toLocaleString("fr-FR",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"}):"Durée invalide · essaie 45min ou 1h30";
  }
  $("minu-duree").addEventListener("input",apercuDuree);
  $("minu-duree").addEventListener("focus",apercuDuree);
  $("minu-duree").addEventListener("blur",()=>{$("minu-apercu").textContent=""});
  function afficherModeles() {
    const zone = $("minu-modeles");
    zone.replaceChildren();
    const deja = new Set(MODELES.map((m) => m.nom + "|" + m.duree));
    const tous = [...MODELES, ...recents().filter((r) => !deja.has(r.nom + "|" + r.duree))];
    for (const m of tous) {
      const b = el("button", "minu-modele", Minuteurs.icone(m.categorie) + " " + m.nom + " · " + Minuteurs.formatDuree(Minuteurs.lireDuree(m.duree)));
      b.title = m.titre || "Remplir avec ce minuteur";
      b.addEventListener("click", () => {remplir(m);apercuDuree()});
      zone.append(b);
    }
  }

  let persosAffiches = null;
  function afficherPersos() {
    const sel = $("minu-perso");
    const noms = (((typeof config !== "undefined" && config.persos) || []).map((p) => p.nom).filter(Boolean)).join("|");
    if (noms === persosAffiches) return;
    persosAffiches = noms;
    const choisi = sel.value;
    sel.replaceChildren(new Option("Aucun perso", ""));
    const persos = (typeof config !== "undefined" && config.persos) || [];
    for (const p of persos) if (p.nom) sel.append(new Option(p.nom, p.nom));
    sel.value = [...sel.options].some((o) => o.value === choisi) ? choisi : "";
  }

  function boutonSur(texte, titre, action) {
    const b = el("button", "", texte);
    b.title = titre;
    b.addEventListener("click", () => {
      if (b.dataset.confirme !== "1") {
        b.dataset.confirme = "1"; b.textContent = "Sûr ?"; b.classList.add("confirme");
        setTimeout(() => { if (b.isConnected) { b.dataset.confirme = ""; b.textContent = texte; b.classList.remove("confirme"); } }, 2500);
        return;
      }
      b.classList.remove("confirme");
      action();
    });
    return b;
  }

  async function agir(id, action) {
    try { liste = await invoke("action_minuteur", { id, action }); afficher(); }
    catch (e) { message(e, "erreur"); }
  }

  function etatDe(m, maintenant) {
    if (m.fini && !m.fin_ms) return "fini";
    if (m.fin_ms) return "marche";
    if (m.reste_ms != null) return "pause";
    return "arrete";
  }

  // Ordre : finis, puis ceux qui tournent (le plus proche d'abord), en pause, arrêtés.
  function trier(l, maintenant) {
    const rang = { fini: 0, marche: 1, pause: 2, arrete: 3 };
    return [...l].sort((a, b) => {
      const ea = etatDe(a, maintenant), eb = etatDe(b, maintenant);
      if (ea !== eb) return rang[ea] - rang[eb];
      if (ea === "marche") return a.fin_ms - b.fin_ms;
      return a.id - b.id;
    });
  }

  function ligne(m, maintenant) {
    const e = etatDe(m, maintenant);
    const d = el("div", "minu " + e + (m.fini ? " fini" : ""));
    d.dataset.id = m.id;
    d.append(el("span", "ico", Minuteurs.icone(m.categorie)));
    const t = el("div");
    t.append(el("div", "nom", m.nom + (m.perso ? " · " + m.perso : "")));
    let sous = Minuteurs.formatDuree(m.duree_s) + (m.repete ? " · recommence" : "") + (m.son ? "" : " · sans son");
    if (e === "marche") sous += " · fin à " + new Date(m.fin_ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
      + (new Date(m.fin_ms).toDateString() !== new Date(maintenant).toDateString() ? " (" + new Date(m.fin_ms).toLocaleDateString("fr-FR", { weekday: "short" }) + ")" : "");
    t.append(el("div", "sous", sous));
    d.append(t);
    let texteReste = "—";
    let part = 0;
    if (e === "marche") { const r = m.fin_ms - maintenant; texteReste = Minuteurs.formatReste(r); part = 1 - r / (m.duree_s * 1000); }
    else if (e === "pause") { texteReste = "⏸ " + Minuteurs.formatReste(m.reste_ms); part = 1 - m.reste_ms / (m.duree_s * 1000); }
    else if (e === "fini") { texteReste = "Fini ✓"; part = 1; }
    else texteReste = "arrêté";
    d.append(el("span", "reste", texteReste));
    const actions = el("div", "actions");
    const b = (texte, titre, action) => { const x = el("button", "", texte); x.title = titre; x.addEventListener("click", action); return x; };
    if (m.fini) actions.append(b("OK", "C'est vu", () => agir(m.id, "vu")));
    if (e === "marche") actions.append(b("⏸", "Pause", () => agir(m.id, "pause")));
    else if (e === "pause") actions.append(b("▶", "Reprendre", () => agir(m.id, "reprendre")));
    actions.append(b(e === "arrete" || e === "fini" ? "▶" : "↻", e === "arrete" || e === "fini" ? "Lancer" : "Recommencer depuis le début", () => agir(m.id, "demarrer")));
    if (e === "marche" || e === "pause") actions.append(b("■", "Arrêter (le garder dans la liste)", () => agir(m.id, "arreter")));
    actions.append(b(m.son ? "🔔" : "🔕", m.son ? "Couper le son de ce minuteur" : "Remettre le son", () => agir(m.id, "son")));
    actions.append(b("🗄", "Ranger dans les archives (garde la trace)", () => agir(m.id, "archiver")));
    actions.append(boutonSur("✕", "Supprimer ce minuteur", () => agir(m.id, "supprimer")));
    d.append(actions);
    const jauge = el("div", "jauge");
    const barre = el("span");
    barre.style.width = Math.round(Math.min(1, Math.max(0, part)) * 100) + "%";
    jauge.append(barre);
    d.append(jauge);
    return d;
  }

  function afficher() {
    const zone = $("minu-liste");
    if (!zone) return;
    // Ne pas casser un double clic de confirmation en cours.
    if (zone.querySelector("button.confirme")) { majTemps(); return; }
    const maintenant = Date.now();
    zone.replaceChildren();
    const tries = trier(liste, maintenant);
    if (!tries.length) zone.append(el("div", "vide", "Aucun minuteur. Choisis un modèle ci-dessous ou crée le tien."));
    for (const m of tries) zone.append(ligne(m, maintenant));
    resume(maintenant);
  }

  // Chaque seconde : seulement les textes qui bougent.
  function majTemps() {
    const maintenant = Date.now();
    for (const m of liste) {
      const d = document.querySelector('.minu[data-id="' + m.id + '"]');
      if (!d || !m.fin_ms) continue;
      const r = m.fin_ms - maintenant;
      d.querySelector(".reste").textContent = Minuteurs.formatReste(r);
      d.querySelector(".jauge span").style.width = Math.round(Math.min(1, Math.max(0, 1 - r / (m.duree_s * 1000))) * 100) + "%";
    }
    resume(maintenant);
  }

  function resume(maintenant) {
    const enCours = liste.filter((m) => m.fin_ms).sort((a, b) => a.fin_ms - b.fin_ms);
    const z = $("minu-resume");
    if (!z) return;
    z.textContent = enCours.length ? "prochain : " + enCours[0].nom + " dans " + Minuteurs.formatReste(enCours[0].fin_ms - maintenant) : "";
  }

  async function lancer() {
    const nom = $("minu-nom").value.trim();
    const texte = $("minu-duree").value.trim();
    const duree = Minuteurs.lireDuree(texte);
    if (!nom) { message("Donne un nom au minuteur (ex. Enclos Cra).", "erreur"); $("minu-nom").focus(); return; }
    if (!Number.isFinite(duree) || duree <= 0) { message("Durée non comprise. Exemples : 12h, 1h30, 45min, 90s.", "erreur"); $("minu-duree").focus(); return; }
    try {
      liste = await invoke("creer_minuteur", {
        nom, dureeS: duree, categorie, perso: $("minu-perso").value,
        repete: $("minu-repete").checked, son: $("minu-son").checked,
      });
      retenirRecent(nom, texte, categorie);
      message("Minuteur « " + nom + " » lancé : " + Minuteurs.formatDuree(duree) + ".");
      $("minu-apercu").textContent=""; $("minu-nom").value = ""; $("minu-duree").value = ""; $("minu-repete").checked = false; categorie = "perso";
      afficherModeles();
      afficher();
    } catch (e) { message(e, "erreur"); }
  }

  // ---------- Archives : historique des minuteurs (runs de donjon…) ----------
  const Archives = (function () {
    let archives = [];
    let ouvert = false;
    const coches = new Set();
    const filtre = { categorie: "", perso: "*", issue: "" };
    const ISSUES = { fini: "arrivé à zéro", arrete: "arrêté", archive: "rangé" };
    const NOMS_CAT = { enclos: "Enclos", craft: "Craft", evenement: "Événement", perso: "Perso", rappel: "Rappel", donjon: "Donjon" };
    const MAX_LIGNES = 200;

    function dateCourte(ms) {
      const d = new Date(ms);
      return d.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    }

    // Arrondi à la minute au-delà d'une minute (« 15 min » plutôt que « 15 min 1 s »).
    const duree = (sec) => Minuteurs.formatDuree(sec >= 60 ? Math.round(sec / 60) * 60 : sec);

    function filtrees() {
      return archives
        .filter((a) => !filtre.categorie || (a.categorie || "perso") === filtre.categorie)
        .filter((a) => filtre.perso === "*" || (a.perso || "") === filtre.perso)
        .filter((a) => !filtre.issue || a.issue === filtre.issue)
        .sort((a, b) => b.fin_ms - a.fin_ms || b.id - a.id);
    }

    function bouton() {
      const b = $("minu-archives-bouton");
      if (!b) return;
      b.textContent = "📜 Archives" + (archives.length ? " (" + archives.length + ")" : "");
      b.classList.toggle("actif", ouvert);
    }

    function choix(id, valeur, options, titre) {
      const sel = el("select");
      sel.id = id;
      sel.title = titre;
      for (const [v, t] of options) sel.append(new Option(t, v));
      sel.value = options.some(([v]) => v === valeur) ? valeur : options[0][0];
      return sel;
    }

    async function supprimer(ids, tout) {
      try {
        archives = await invoke("supprimer_archives", { ids, tout: !!tout });
        for (const id of ids) coches.delete(id);
        if (tout) coches.clear();
        message(tout ? "Archives vidées." : (ids.length > 1 ? ids.length + " archives supprimées." : "Archive supprimée."));
        afficher();
      } catch (e) { message(e, "erreur"); }
    }

    async function relancer(a) {
      try {
        liste = await invoke("creer_minuteur", { nom: a.nom, dureeS: a.duree_s, categorie: a.categorie || "perso", perso: a.perso || "", repete: false, son: true });
        message("Minuteur « " + a.nom + " » relancé : " + Minuteurs.formatDuree(a.duree_s) + ".");
        window.dispatchEvent(new Event("minuteurs-relance"));
      } catch (e) { message(e, "erreur"); }
    }

    function afficher() {
      bouton();
      const zone = $("minu-archives");
      if (!zone) return;
      zone.hidden = !ouvert;
      if (!ouvert) return;
      if (zone.querySelector("button.confirme")) return;
      zone.replaceChildren();
      const titre = el("div", "minu-arch-titre");
      titre.append(el("h3", "", "Archives des minuteurs"));
      titre.append(el("span", "aide", "Chaque minuteur arrivé à zéro, arrêté ou rangé (🗄) laisse une ligne ici. En donjon : lance « Donjon », arrête-le à la sortie, le temps réel est gardé."));
      zone.append(titre);
      if (!archives.length) { zone.append(el("div", "vide", "Rien pour l'instant.")); return; }

      // Filtres : type, perso, issue.
      const cats = [...new Set(archives.map((a) => a.categorie || "perso"))].sort();
      const persos = [...new Set(archives.map((a) => a.perso || ""))].sort((x, y) => x.localeCompare(y, "fr"));
      const barre = el("div", "minu-arch-filtres");
      const fCat = choix("minu-arch-cat", filtre.categorie, [["", "Tous les types"], ...cats.map((c) => [c, Minuteurs.icone(c) + " " + (NOMS_CAT[c] || c)])], "Filtrer par type");
      const fPerso = choix("minu-arch-perso", filtre.perso, [["*", "Tous les persos"], ...persos.map((p) => [p, p || "Sans perso"])], "Filtrer par perso");
      const fIssue = choix("minu-arch-issue", filtre.issue, [["", "Toutes les fins"], ["fini", "Arrivés à zéro"], ["arrete", "Arrêtés en route"], ["archive", "Rangés à la main"]], "Filtrer par façon de finir");
      fCat.addEventListener("change", () => { filtre.categorie = fCat.value; coches.clear(); afficher(); });
      fPerso.addEventListener("change", () => { filtre.perso = fPerso.value; coches.clear(); afficher(); });
      fIssue.addEventListener("change", () => { filtre.issue = fIssue.value; coches.clear(); afficher(); });
      barre.append(fCat, fPerso, fIssue);
      zone.append(barre);

      const vues = filtrees();
      // Petit bilan : nombre, temps total, moyenne, meilleur temps (runs de donjon).
      const temps = vues.map((a) => a.duree_reelle_s).filter((s) => s > 0);
      const total = temps.reduce((x, y) => x + y, 0);
      let bilan = vues.length + (vues.length > 1 ? " lignes" : " ligne");
      if (temps.length) bilan += " · total " + duree(total) + " · moyenne " + duree(total / temps.length) + " · plus rapide " + duree(Math.min(...temps));
      zone.append(el("div", "minu-arch-bilan", bilan));

      // Sélection et suppression en lot.
      const lot = el("div", "minu-arch-lot");
      const tout = el("label", "case");
      const caseTout = el("input");
      caseTout.type = "checkbox";
      caseTout.id = "minu-arch-tout";
      caseTout.checked = vues.length > 0 && vues.every((a) => coches.has(a.id));
      caseTout.addEventListener("change", () => { for (const a of vues) caseTout.checked ? coches.add(a.id) : coches.delete(a.id); afficher(); });
      tout.append(caseTout, document.createTextNode(" Tout cocher"));
      lot.append(tout);
      const choisis = vues.filter((a) => coches.has(a.id)).map((a) => a.id);
      const supprSel = boutonSur("Supprimer la sélection (" + choisis.length + ")", "Supprimer les archives cochées", () => supprimer(choisis));
      supprSel.id = "minu-arch-suppr";
      supprSel.disabled = !choisis.length;
      lot.append(supprSel);
      if (!filtre.categorie && filtre.perso === "*" && !filtre.issue) {
        const vider = boutonSur("Tout effacer", "Vider toutes les archives", () => supprimer([], true));
        vider.id = "minu-arch-vider";
        lot.append(vider);
      }
      zone.append(lot);

      const l = el("div", "minu-arch-liste");
      for (const a of vues.slice(0, MAX_LIGNES)) {
        const d = el("div", "minu-arch " + a.issue + (coches.has(a.id) ? " coche" : ""));
        d.dataset.id = a.id;
        const c = el("input");
        c.type = "checkbox";
        c.checked = coches.has(a.id);
        c.title = "Cocher pour supprimer en lot";
        c.addEventListener("change", () => { c.checked ? coches.add(a.id) : coches.delete(a.id); afficher(); });
        d.append(c, el("span", "ico", Minuteurs.icone(a.categorie)));
        const t = el("div");
        t.append(el("div", "nom", a.nom + (a.perso ? " · " + a.perso : "")));
        t.append(el("div", "sous", dateCourte(a.fin_ms) + " · " + (ISSUES[a.issue] || a.issue)));
        d.append(t);
        const texteDuree = a.issue === "fini" ? duree(a.duree_s)
          : (a.duree_reelle_s ? duree(a.duree_reelle_s) : "—") + " / " + duree(a.duree_s);
        d.append(el("span", "duree", texteDuree));
        const actions = el("div", "actions");
        const r = el("button", "", "↻");
        r.title = "Relancer ce minuteur";
        r.addEventListener("click", () => relancer(a));
        actions.append(r, boutonSur("✕", "Supprimer cette archive", () => supprimer([a.id])));
        d.append(actions);
        l.append(d);
      }
      zone.append(l);
      if (vues.length > MAX_LIGNES) zone.append(el("div", "vide", "… et " + (vues.length - MAX_LIGNES) + " plus anciennes (filtre pour les voir)."));
    }

    function recevoir(a) {
      archives = a;
      const ids = new Set(archives.map((x) => x.id));
      for (const id of [...coches]) if (!ids.has(id)) coches.delete(id);
      afficher();
    }

    async function demarrer() {
      const b = $("minu-archives-bouton");
      if (!b) return;
      b.addEventListener("click", () => { ouvert = !ouvert; afficher(); if (ouvert) $("minu-archives").scrollIntoView({ block: "nearest" }); });
      try { archives = await invoke("minuteurs_archives"); } catch (_) { archives = []; }
      afficher();
    }

    return { demarrer, recevoir };
  })();

  async function demarrer() {
    if (!$("minu-liste")) return;
    window.addEventListener("minuteurs-relance", afficher);
    afficherModeles();
    afficherPersos();
    setTimeout(afficherPersos, 300);
    $("minu-lancer").addEventListener("click", lancer);
    for (const id of ["minu-nom", "minu-duree"]) {
      $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); lancer(); } });
    }
    // Un nom tapé à la main = minuteur perso (sauf s'il vient d'un modèle).
    $("minu-nom").addEventListener("input", () => { if (!MODELES.some((m) => m.nom === $("minu-nom").value)) categorie = "perso"; });
    $("minu-perso").addEventListener("focus", afficherPersos);
    try {
      await window.__TAURI__.event.listen("minuteurs-maj", (e) => { liste = e.payload || []; afficher(); });
      await window.__TAURI__.event.listen("minuteur-fini", (e) => {
        const noms = (e.payload || []).map((m) => m.nom).join(", ");
        if (noms) message("⏰ Fini : " + noms);
      });
      await window.__TAURI__.event.listen("minuteurs-archives-maj", (e) => { Archives.recevoir(e.payload || []); });
    } catch (_) {}
    Archives.demarrer();
    try { liste = await invoke("minuteurs"); } catch (_) { liste = []; }
    afficher();
    setInterval(() => { if (!document.hidden) { majTemps(); afficherPersos(); } }, 1000);
  }
  demarrer();
})();
