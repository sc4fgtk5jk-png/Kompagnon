// Fiches de donjon (feuille de route 0.56), onglet Donjons.
// Liste des donjons (DofusDB), recherche, fiche : STRATÉGIE d'abord (écrite par le joueur,
// gardée dans localStorage « donjon-strategies »), puis boss (résistances, faiblesse), défis et
// succès (information seulement), clé, niveau, salles, entrée (/travel copié).
(function () {
  const el = (id) => document.getElementById(id);
  if (!el("section-donjons")) return;
  const ELEMENTS = { neutre: "⚪ Neutre", terre: "🟤 Terre", feu: "🔴 Feu", eau: "🔵 Eau", air: "🟢 Air" };
  const CHAMPS = [
    ["resume", "Résumé en 3 lignes"],
    ["salles", "Ordre des salles"],
    ["roles", "Rôles (qui tank, qui soigne, qui tape)"],
    ["pieges", "Pièges et mécaniques"],
    ["compo", "Composition conseillée"],
    ["erreurs", "Erreurs fréquentes"],
  ];
  const CLE = "donjon-strategies";
  let liste = [];
  let charge = false;
  let choisi = null;
  // Donjons de La Source intégrés à Kompagnon (marchent sans réseau) : id (et version Aventure) → infos.
  let source = [];
  let filtreSource = false;
  invoke("donjons_la_source").then((v) => { source = (v && v.donjons) || []; afficherListe(); }).catch(() => {});
  const deLaSource = (id) => source.find((d) => d.id === id || d.aventure === id);

  const strategies = () => { try { return JSON.parse(localStorage.getItem(CLE) || "{}"); } catch (_) { return {}; } };
  function sauverStrategie(id, champ, texte) {
    const s = strategies();
    s[id] = Object.assign({}, s[id], { [champ]: texte });
    try { localStorage.setItem(CLE, JSON.stringify(s)); } catch (_) {}
  }
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  function afficherListe() {
    const q = norm(el("donjons-cherche").value.trim());
    const n = Number(q);
    const ul = el("donjons-liste");
    ul.innerHTML = "";
    // Sans réseau, la liste de La Source reste disponible (données intégrées).
    const base = liste.length ? liste : source.map((d) => ({ id: d.id, nom: d.nom, niveau: d.niveau, boss: [d.boss[0]] }));
    const trouves = base.filter((d) => (!filtreSource || deLaSource(d.id)) && (!q || (Number.isFinite(n) && q !== "" ? Math.abs(d.niveau - n) <= 10 : norm(d.nom).includes(q))));
    for (const d of trouves.slice(0, 250)) {
      const li = document.createElement("li");
      li.dataset.id = d.id;
      li.className = d.id === choisi ? "actif" : "";
      li.innerHTML = '<span class="niv"></span> <span class="nom"></span>';
      li.querySelector(".niv").textContent = d.niveau;
      li.querySelector(".nom").textContent = (deLaSource(d.id) ? "🌊 " : "") + d.nom;
      li.addEventListener("click", () => ouvrir(d.id));
      ul.appendChild(li);
    }
    if (!trouves.length) ul.innerHTML = '<li class="vide">Aucun donjon trouvé.</li>';
  }

  function section(titre, classe) {
    const s = document.createElement("section");
    s.className = "df-bloc " + (classe || "");
    const h = document.createElement("h3");
    h.textContent = titre;
    s.appendChild(h);
    return s;
  }

  function afficherFiche(f) {
    const a = el("donjon-fiche");
    a.hidden = false;
    a.innerHTML = "";
    const tete = document.createElement("header");
    tete.innerHTML = '<h3 class="df-nom"></h3><p class="df-infos"></p>';
    tete.querySelector(".df-nom").textContent = f.nom;
    const infos = [`Niveau conseillé ${f.niveau}`, f.niveau_min ? `minimum ${f.niveau_min}` : "", f.salles ? `${f.salles} salles` : ""].filter(Boolean).join(" · ");
    tete.querySelector(".df-infos").textContent = infos;
    const src = deLaSource(f.id);
    if (!f.entree && src) f.entree = src.entree;
    if (src) {
      const m = document.createElement("p");
      m.className = "df-infos df-source";
      m.textContent = "🌊 La Source" + (src.monde === 43 ? " · entrée dans les Profondeurs Turquoise" : "") + " · boss : " + src.boss[1];
      tete.appendChild(m);
    }
    if (f.entree) {
      const b = document.createElement("button");
      b.className = "lien df-travel";
      b.textContent = `📍 Entrée [${f.entree[0]},${f.entree[1]}] : copier /travel`;
      b.addEventListener("click", async () => {
        try { await invoke("copier", { texte: `/travel ${f.entree[0]},${f.entree[1]}` }); } catch (_) {}
        if (typeof message === "function") message(`/travel ${f.entree[0]},${f.entree[1]} copié : colle-le dans le chat du jeu.`);
      });
      tete.appendChild(b);
    }
    if (window.__soiree) {
      const s = document.createElement("button");
      s.className = "lien df-soiree";
      const maj = () => { s.textContent = window.__soiree.contient(f.id) ? "🌙 Retirer de ma soirée" : "🌙 Ajouter à ma soirée"; };
      maj();
      s.addEventListener("click", () => { window.__soiree.basculer(f.id, f.nom); maj(); });
      tete.appendChild(s);
    }
    a.appendChild(tete);

    // 1. Stratégie (en premier, écrite par le joueur).
    const strat = section("🧭 Stratégie", "df-strategie");
    const s = strategies()[f.id] || {};
    for (const [champ, libelle] of CHAMPS) {
      const l = document.createElement("label");
      l.textContent = libelle;
      const t = document.createElement("textarea");
      t.rows = champ === "resume" ? 3 : 2;
      t.dataset.champ = champ;
      t.value = s[champ] || "";
      t.placeholder = champ === "resume" ? "Ta stratégie en 3 lignes (tu peux t'aider d'un guide, Kompagnon ne recopie pas leurs textes)" : "";
      t.addEventListener("input", () => sauverStrategie(f.id, champ, t.value));
      l.appendChild(t);
      strat.appendChild(l);
    }
    const guide = document.createElement("button");
    guide.className = "lien";
    guide.textContent = "🔗 Chercher un guide de ce donjon";
    guide.addEventListener("click", () => invoke("ouvrir_lien", { url: "https://www.google.com/search?q=" + encodeURIComponent("Dofus donjon " + f.nom + " guide") }).catch(() => {}));
    strat.appendChild(guide);
    a.appendChild(strat);

    // 2. Défis et succès (information seulement).
    if (f.succes && f.succes.length) {
      const sc = section("🏆 Défis et succès du donjon", "df-succes");
      const ul = document.createElement("ul");
      for (const x of f.succes) {
        const li = document.createElement("li");
        li.innerHTML = "<strong></strong> <span></span>";
        li.querySelector("strong").textContent = x.nom;
        li.querySelector("span").textContent = x.description ? "— " + x.description : "";
        // Mon placement pour ce défi (écrit par le joueur, gardé sur son PC).
        const cle = "placement-" + x.id;
        const note = (strategies()[f.id] || {})[cle] || "";
        const btn = document.createElement("button");
        btn.className = "lien df-placement-btn";
        btn.textContent = note ? " 📍 mon placement" : " 📍 noter mon placement";
        const ta = document.createElement("textarea");
        ta.className = "df-placement";
        ta.rows = 2;
        ta.dataset.defi = x.id;
        ta.value = note;
        ta.placeholder = "Où te placer, quoi éviter pour réussir ce défi…";
        ta.hidden = !note;
        ta.addEventListener("input", () => sauverStrategie(f.id, cle, ta.value));
        btn.addEventListener("click", () => { ta.hidden = !ta.hidden; if (!ta.hidden) ta.focus(); });
        li.append(btn, ta);
        ul.appendChild(li);
      }
      sc.appendChild(ul);
      const n = document.createElement("p");
      n.className = "aide";
      n.textContent = "Pour information : Kompagnon ne valide rien, c'est le jeu qui compte tes défis.";
      sc.appendChild(n);
      a.appendChild(sc);
    }

    // 3. Boss : résistances et faiblesse.
    for (const b of f.boss || []) {
      const bs = section("👑 " + b.nom + (b.niveau ? ` (niveau ${b.niveau})` : ""), "df-boss");
      const p = document.createElement("p");
      p.textContent = `${b.pv.toLocaleString("fr-FR")} PV · ${b.pa} PA · ${b.pm} PM · Faiblesse : ${b.faiblesses.map((e) => ELEMENTS[e]).join(", ")}`;
      bs.appendChild(p);
      const t = document.createElement("div");
      t.className = "df-res";
      for (const e of Object.keys(ELEMENTS)) {
        const c = document.createElement("span");
        c.className = "df-res-case" + (b.faiblesses.includes(e) ? " faible" : "");
        c.textContent = `${ELEMENTS[e]} ${b.resistances[e]} %`;
        t.appendChild(c);
      }
      bs.appendChild(t);
      a.appendChild(bs);
    }

    // 4. Clé et monstres.
    const autres = section("🗝 Clé et monstres", "df-autres");
    const cle = document.createElement("p");
    cle.textContent = f.cle && f.cle.length ? "Clé : " + f.cle.map((c) => `${c[2]} × ${c[1] || "objet " + c[0]}`).join(", ") : "Pas de clé demandée.";
    autres.appendChild(cle);
    if (f.monstres && f.monstres.length) {
      const m = document.createElement("p");
      m.textContent = "Monstres : " + f.monstres.map((x) => x[1]).filter(Boolean).join(", ");
      autres.appendChild(m);
    }
    a.appendChild(autres);

    // 5. Plan des salles : une ligne par salle, écrite par le joueur (gardée sur son PC).
    if (f.salles > 0) {
      const plan = section("🗺 Plan des salles", "df-plan");
      const ol = document.createElement("ol");
      ol.className = "df-salles";
      for (let i = 1; i <= f.salles; i++) {
        const li = document.createElement("li");
        const inp = document.createElement("input");
        inp.type = "text";
        inp.dataset.salle = i;
        inp.value = (strategies()[f.id] || {})["salle-" + i] || "";
        inp.placeholder = i === f.salles ? "Salle du boss : placement, qui tape quoi…" : "Monstres, dangers, placement…";
        inp.addEventListener("input", () => sauverStrategie(f.id, "salle-" + i, inp.value));
        li.appendChild(inp);
        ol.appendChild(li);
      }
      plan.appendChild(ol);
      a.appendChild(plan);
    }

  }

  async function ouvrir(id) {
    choisi = id;
    afficherListe();
    const a = el("donjon-fiche");
    a.hidden = false;
    a.innerHTML = '<p class="aide">Chargement de la fiche…</p>';
    try {
      afficherFiche(await invoke("donjon_fiche", { id }));
    } catch (e) {
      const src = deLaSource(id);
      if (src) {
        // Sans réseau : la fiche de base de La Source (intégrée), avec ta stratégie.
        afficherFiche({ id, nom: src.nom, niveau: src.niveau, niveau_min: 0, salles: 0, entree: src.entree, cle: [], boss: [], monstres: [], succes: [] });
        const n = document.createElement("p");
        n.className = "secours";
        n.textContent = "⚠ DofusDB ne répond pas : fiche réduite (données de La Source intégrées à Kompagnon).";
        a.insertBefore(n, a.firstChild);
      } else afficherErreur(a, String(e), () => ouvrir(id));
    }
  }

  function afficherErreur(zone, texte, reessayer) {
    zone.innerHTML = "";
    const p = document.createElement("p");
    p.className = "erreur";
    p.textContent = texte + " (3 essais faits, et rien de gardé sur ton PC pour l'instant.)";
    const b = document.createElement("button");
    b.textContent = "↻ Réessayer";
    b.addEventListener("click", reessayer);
    zone.append(p, b);
  }

  async function chargerListe() {
    if (charge) return;
    charge = true;
    el("donjons-liste").innerHTML = '<li class="vide">Chargement des donjons…</li>';
    try {
      liste = await invoke("donjons_liste");
      afficherListe();
    } catch (e) {
      charge = false;
      const li = document.createElement("li");
      el("donjons-liste").innerHTML = "";
      el("donjons-liste").appendChild(li);
      afficherErreur(li, String(e), chargerListe);
    }
  }

  // Bandeau de secours : DofusDB en panne, données gardées sur le PC.
  function secours(date) {
    const s = el("donjons-secours");
    s.hidden = !date;
    if (!date) return;
    s.innerHTML = "";
    const t = document.createElement("span");
    t.textContent = `⚠ DofusDB ne répond pas : données gardées sur ton PC, du ${date}.`;
    const b = document.createElement("button");
    b.className = "lien";
    b.textContent = "↻ Réessayer";
    b.addEventListener("click", () => { s.hidden = true; liste = []; charge = false; chargerListe(); if (choisi) ouvrir(choisi); });
    s.append(t, " ", b);
  }

  el("donjons-cherche").addEventListener("input", afficherListe);
  el("donjons-source").addEventListener("click", () => {
    filtreSource = !filtreSource;
    el("donjons-source").classList.toggle("actif", filtreSource);
    afficherListe();
  });
  // Chargé seulement à la première ouverture de l'onglet Donjons (pas d'appel réseau sinon).
  const panneau = el("section-donjons").closest(".panneau");
  const observer = new MutationObserver(() => { if (panneau && !panneau.hidden) chargerListe(); });
  if (panneau) observer.observe(panneau, { attributes: true, attributeFilter: ["hidden"] });
  if (!panneau || !panneau.hidden) chargerListe();
  try { listen("donnees-secours", (e) => secours(e.payload)); } catch (_) {}
  invoke("etat_donnees").then((e) => secours(e && e.secours)).catch(() => {});
  window.__donjons = { ouvrir };
  // Donjon repéré en jeu (bouton ⚔ de la barre, bannière de la carte, ou mode « auto »).
  try { window.__TAURI__.event.listen("donjon-ouvrir", (e) => { const id = Number(e.payload); if (id) ouvrir(id); }); } catch (_) {}
})();
