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

  function afficherModeles() {
    const zone = $("minu-modeles");
    zone.replaceChildren();
    const deja = new Set(MODELES.map((m) => m.nom + "|" + m.duree));
    const tous = [...MODELES, ...recents().filter((r) => !deja.has(r.nom + "|" + r.duree))];
    for (const m of tous) {
      const b = el("button", "minu-modele", Minuteurs.icone(m.categorie) + " " + m.nom + " · " + Minuteurs.formatDuree(Minuteurs.lireDuree(m.duree)));
      b.title = m.titre || "Remplir avec ce minuteur";
      b.addEventListener("click", () => remplir(m));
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
      $("minu-nom").value = ""; $("minu-duree").value = ""; $("minu-repete").checked = false; categorie = "perso";
      afficherModeles();
      afficher();
    } catch (e) { message(e, "erreur"); }
  }

  async function demarrer() {
    if (!$("minu-liste")) return;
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
    } catch (_) {}
    try { liste = await invoke("minuteurs"); } catch (_) { liste = []; }
    afficher();
    setInterval(() => { if (!document.hidden) { majTemps(); afficherPersos(); } }, 1000);
  }
  demarrer();
})();
