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
  // Mode du donjon d'après son nom (le jeu nomme ainsi ses versions) + stratégies rédigées.
  let rediges = new Set();
  invoke("donjons_rediges").then((ids) => { rediges = new Set(ids || []); afficherListe(); }).catch(() => {});
  const modeDe = (d) => /\(Aventure\)/i.test(d.nom) || source.some((s) => s.aventure === d.id) ? "aventure" : /^Exp[ée]dition/i.test(d.nom) ? "expedition" : "normal";
  const bonMode = (d, m) => !m || (m === "redige" ? rediges.has(d.id) : modeDe(d) === m);

  const strategies = () => { try { return JSON.parse(localStorage.getItem(CLE) || "{}"); } catch (_) { return {}; } };
  function sauverStrategie(id, champ, texte) {
    const s = strategies();
    s[id] = Object.assign({}, s[id], { [champ]: texte });
    try { localStorage.setItem(CLE, JSON.stringify(s)); } catch (_) {}
  }
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  // Les sept portes sont locales. Les versions Aventure partagent la même illustration.
  function porte(d) {
    const src = deLaSource(d.id);
    const img = document.createElement("img");
    img.alt = "";
    img.className = "dj-porte";
    const themes = [
      [/mer|plage|aquat|kralamoure|corail|poisson/, 220],
      [/foret|bois|bouftou|champ|arbre/, 216],
      [/vent|sable|nuage|air/, 214],
      [/feu|forge|lave|volcan/, 212],
      [/ombre|mort|squelette|crypte/, 210],
      [/roi|royal|reine|chateau/, 218],
    ];
    const nom = norm(d.nom);
    const motif = src?.id ?? themes.find(([re]) => re.test(nom))?.[1] ?? 208;
    img.src = "portes/" + motif + ".svg";
    return img;
  }

  function afficherListe() {
    const q = norm(el("donjons-cherche").value.trim());
    const n = Number(q);
    const ul = el("donjons-liste");
    ul.innerHTML = "";
    // Sans réseau, la liste de La Source reste disponible (données intégrées).
    const base = liste.length ? liste : source.map((d) => ({ id: d.id, nom: d.nom, niveau: d.niveau, boss: [d.boss[0]] }));
    const mode = (el("donjons-mode") || {}).value || "";
    const trouves = base.filter((d) => (!filtreSource || deLaSource(d.id)) && bonMode(d, mode) && (!q || (Number.isFinite(n) && q !== "" ? Math.abs(d.niveau - n) <= 10 : norm(d.nom).includes(q) || norm(deLaSource(d.id)?.boss?.[1]).includes(q))));
    for (const d of trouves.slice(0, 250)) {
      const li = document.createElement("li");
      li.dataset.id = d.id;
      li.className = d.id === choisi ? "actif" : "";
      li.innerHTML = '<span class="niv"></span> <span class="nom"></span>';
      li.querySelector(".niv").textContent = d.niveau;
      li.querySelector(".nom").textContent = (deLaSource(d.id) ? "🌊 " : "") + d.nom + (rediges.has(d.id) ? " ✍" : "");
      const boss = deLaSource(d.id)?.boss?.[1];
      if (boss) {
        const detail = document.createElement("small");
        detail.textContent = boss;
        li.appendChild(detail);
      }
      if (el("donjon-fiche").hidden) {
        const visuel = document.createElement("div");
        visuel.className = "dj-visuel";
        visuel.append(porte(d));
        for(const id of (d.boss||[]).slice(0,2))portraitMonstre(visuel,{id},"boss");
        li.prepend(visuel);
      }
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      li.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          li.click();
        }
      });
      if (rediges.has(d.id)) li.title = "Stratégie rédigée disponible";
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
    const modeFiche = modeDe(f);
    if (modeFiche !== "normal") {
      const m = document.createElement("p");
      m.className = "df-infos df-mode";
      m.textContent = modeFiche === "aventure"
        ? "🧭 Mode Aventure : monstres au niveau du perso le plus haut de l'équipe, moins d'ennemis, butin réduit. Obligatoire pendant les quêtes de La Source."
        : "🔥 Expédition : version renforcée du donjon d'origine (monstres niveau 200 et plus).";
      tete.appendChild(m);
    }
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
    // Signaler une erreur sur la fiche (0.59.7) : part chez le créateur de Kompagnon.
    if (window.__envoyerAvis) {
      const zoneS = document.createElement("div");
      zoneS.className = "df-signaler";
      const bS = document.createElement("button");
      bS.className = "lien";
      bS.textContent = "⚠ Signaler une erreur sur cette fiche";
      bS.addEventListener("click", () => {
        if (zoneS.querySelector("textarea")) return;
        const t = document.createElement("textarea");
        t.rows = 2;
        t.placeholder = "Qu'est-ce qui est faux ou qui manque ?";
        const ok = document.createElement("button");
        ok.textContent = "Envoyer";
        const etat = document.createElement("span");
        etat.className = "aide";
        ok.addEventListener("click", async () => {
          try { await window.__envoyerAvis("donjon", 0, t.value, f.nom); t.remove(); ok.remove(); etat.textContent = " ✔ Merci, c'est envoyé !"; }
          catch (e) { etat.textContent = " ✖ " + e; }
        });
        zoneS.append(t, ok, etat);
        t.focus();
      });
      zoneS.appendChild(bS);
      tete.appendChild(zoneS);
    }
    const visuel = document.createElement("div");
    visuel.className = "dj-visuel";
    visuel.append(porte(f));
    for(const boss of (f.boss||[]).slice(0,2))portraitMonstre(visuel,boss,"boss");
    tete.prepend(visuel);
    a.appendChild(tete);
    for (const boss of f.boss || []) {
      const faibles = (boss.faiblesses || []).filter(e => ELEMENTS[e]);
      if (!faibles.length) continue;
      const ligne = document.createElement("div");
      ligne.className = "dj-faibles";
      const titre = document.createElement("strong");
      titre.textContent = boss.nom;
      ligne.append(titre);
      for (const e of faibles) {
        const val = boss.resistances?.[e];
        const badge = document.createElement("span");
        badge.textContent = ELEMENTS[e] + (Number.isFinite(val) ? " " + val + " %" : "");
        ligne.append(badge);
      }
      a.append(ligne);
    }

    // 1. Stratégie (en premier) : remplie toute seule (données du jeu + conseils rédigés pour
    // Kompagnon), tes notes perso restent possibles en dessous, repliées.
    quetesDuDonjon(a, f.id);
    const strat = section("🧭 Stratégie", "df-strategie");
    const ecrit = f.guide || {};
    const LIBELLES = Object.fromEntries(CHAMPS);
    for (const [champ] of CHAMPS) {
      if (!ecrit[champ]) continue;
      const p = document.createElement("p");
      p.className = "df-guide";
      const b = document.createElement("b");
      b.textContent = LIBELLES[champ] + " : ";
      p.append(b, ecrit[champ]);
      strat.appendChild(p);
    }
    if ((f.strategie || []).length) {
      const ul = document.createElement("ul");
      ul.className = "df-auto";
      for (const ligne of f.strategie) {
        const li = document.createElement("li");
        li.textContent = ligne;
        ul.appendChild(li);
      }
      strat.appendChild(ul);
    }
    const s = strategies()[f.id] || {};
    const notes = document.createElement("details");
    notes.className = "df-notes";
    notes.open = CHAMPS.some(([c]) => s[c]);
    const sm = document.createElement("summary");
    sm.textContent = "✏ Mes notes perso (facultatif)";
    notes.appendChild(sm);
    for (const [champ, libelle] of CHAMPS) {
      const l = document.createElement("label");
      l.textContent = libelle;
      const t = document.createElement("textarea");
      t.rows = champ === "resume" ? 2 : 1;
      t.dataset.champ = champ;
      t.value = s[champ] || "";
      t.addEventListener("input", () => sauverStrategie(f.id, champ, t.value));
      l.appendChild(t);
      notes.appendChild(l);
    }
    strat.appendChild(notes);
    a.appendChild(strat);

    // 2. Défis : condition du jeu + conseil de placement (rempli tout seul), puis les succès.
    const defis = f.defis || [];
    if (defis.length || (f.succes && f.succes.length)) {
      const sc = section("🏆 Défis et succès du donjon", "df-succes");
      const ul = document.createElement("ul");
      for (const x of f.succes || []) {
        const d = defis.find((y) => y.succes === x.id);
        const li = document.createElement("li");
        const st = document.createElement("strong");
        st.textContent = x.nom;
        li.appendChild(st);
        if (d) {
          li.append(" — " + d.nom + " : " + d.condition);
          const c = document.createElement("div");
          c.className = "df-conseil";
          c.textContent = "📍 " + d.conseil;
          li.appendChild(c);
        } else if (x.description) li.append(" — " + x.description.replace(/\[[a-z]+,\d+\]/g, "").trim());
        // Ma note de placement (facultative).
        const cle = "placement-" + x.id;
        const note = (strategies()[f.id] || {})[cle] || "";
        const btn = document.createElement("button");
        btn.className = "lien df-placement-btn";
        btn.textContent = note ? " ✏ ma note" : " ✏ ajouter une note";
        const ta = document.createElement("textarea");
        ta.className = "df-placement";
        ta.rows = 2;
        ta.dataset.defi = x.id;
        ta.value = note;
        ta.hidden = !note;
        ta.addEventListener("input", () => sauverStrategie(f.id, cle, ta.value));
        btn.addEventListener("click", () => { ta.hidden = !ta.hidden; if (!ta.hidden) ta.focus(); });
        const suivi = document.createElement("button");
        suivi.className = "lien";
        suivi.textContent = "Suivre ce succès";
        suivi.onclick = () => window.voirSucces(x.id);
        li.append(btn, " · ", suivi, ta);
        ul.appendChild(li);
      }
      sc.appendChild(ul);
      const n = document.createElement("p");
      n.className = "aide";
      n.textContent = "Conditions des défis : données du jeu. Conseils 📍 : rédigés pour Kompagnon. Kompagnon ne valide rien, c'est le jeu qui compte tes défis.";
      sc.appendChild(n);
      a.appendChild(sc);
    }

    // 3. Boss : résistances, faiblesse, particularités et sorts.
    for (const b of f.boss || []) {
      const bs = section("👑 " + b.nom + (b.niveau ? ` (niveau ${b.niveau})` : ""), "df-boss");
      const p = document.createElement("p");
      p.textContent = `${b.pv.toLocaleString("fr-FR")} PV · ${b.pa} PA · ${b.pm} PM · Faiblesse : ${b.faiblesses.map((e) => ELEMENTS[e]).join(", ")}`;
      portraitMonstre(bs.firstChild,b);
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
      if ((b.particularites || []).length) {
        const q = document.createElement("p");
        q.className = "df-particularites";
        q.textContent = "⚠ " + b.particularites.join(" · ");
        bs.appendChild(q);
      }
      if ((b.sorts || []).length) {
        const ds = document.createElement("details");
        ds.className = "df-sorts";
        const s2 = document.createElement("summary");
        s2.textContent = `Ses sorts (${b.sorts.length})`;
        ds.appendChild(s2);
        const ul = document.createElement("ul");
        for (const [nom, effet] of b.sorts) {
          const li = document.createElement("li");
          const n = document.createElement("b");
          n.textContent = nom;
          li.append(n, effet ? " — " + effet : "");
          ul.appendChild(li);
        }
        ds.appendChild(ul);
        bs.appendChild(ds);
      }
      a.appendChild(bs);
    }

    // 4. Clé et monstres (niveau, PV, faiblesse, particularités).
    const autres = section("🗝 Clé et monstres", "df-autres");
    const cle = document.createElement("p");
    cle.textContent = f.cle && f.cle.length ? (gameText.en?"Key · ":"Clé : ") + f.cle.map((c) => `${c[2]} × ${gameText.item(c[0],c[1]) || (gameText.en?"item ":"objet ") + c[0]}`).join(", ") : "Pas de clé demandée.";
    autres.appendChild(cle);
    if(f.cle?.length){
      const keys=f.cle.map(([id,nom,quantite])=>({id,nom:nom||"Objet "+id,quantite}));
      for(const key of keys)panierCommun.image(cle,key.id);
      autres.append(panierCommun.action(keys));
    }
    if (f.monstres && f.monstres.length) {
      const ul = document.createElement("ul");
      ul.className = "df-monstres";
      for (const m of f.monstres) {
        const li = document.createElement("li");
        const n = document.createElement("b");
        n.textContent = m.nom;
        li.append(n, ` · niv. ${m.niveau} · ${m.pv.toLocaleString("fr-FR")} PV · faiblesse ${m.faiblesses.map((e) => ELEMENTS[e]).join(", ")}` + (m.particularites.length ? " · ⚠ " + m.particularites.join(", ") : ""));
        portraitMonstre(li, m);
        ul.appendChild(li);
      }
      autres.appendChild(ul);
    }
    a.appendChild(autres);

    // 5. Plan des salles : tes notes par salle (facultatif, replié).
    if (f.salles > 0) {
      const plan = section("🗺 Plan des salles", "df-plan");
      const st = strategies()[f.id] || {};
      const det = document.createElement("details");
      det.open = Object.keys(st).some((k) => k.startsWith("salle-") && st[k]);
      const sm2 = document.createElement("summary");
      sm2.textContent = `${f.salles} salles, la dernière est celle du boss. ✏ Tes notes par salle (facultatif)`;
      det.appendChild(sm2);
      const ol = document.createElement("ol");
      ol.className = "df-salles";
      for (let i = 1; i <= f.salles; i++) {
        const li = document.createElement("li");
        const inp = document.createElement("input");
        inp.type = "text";
        inp.dataset.salle = i;
        inp.value = st["salle-" + i] || "";
        inp.placeholder = i === f.salles ? "Salle du boss" : "";
        inp.addEventListener("input", () => sauverStrategie(f.id, "salle-" + i, inp.value));
        li.appendChild(inp);
        ol.appendChild(li);
      }
      det.appendChild(ol);
      plan.appendChild(det);
      a.appendChild(plan);
    }
    const nav = document.createElement("nav");
    nav.className = "dj-raccourcis";
    nav.setAttribute("aria-label", "Fiche du donjon");
    for (const [type, nom] of [["strategie","Stratégie"],["boss","Boss"],["succes","Succès"],["autres","Clé et monstres"],["plan","Salles"]]) {
      const cible = a.querySelector(".df-" + type);
      if (!cible) continue;
      const bouton = document.createElement("button");
      bouton.textContent = nom;
      bouton.onclick = () => {
        cible.tabIndex = -1;
        cible.focus({preventScroll:true});
        cible.scrollIntoView({block:"start"});
      };
      nav.append(bouton);
    }
    a.insertBefore(nav, strat);
  }

  function retourGalerie(a) {
    const retour = document.createElement("button");
    retour.className = "lien dj-retour";
    retour.textContent = "← Tous les résultats";
    retour.onclick = () => {
      a.hidden = true;
      afficherListe();
      (el("donjons-liste").querySelector(".actif") || el("donjons-cherche")).focus();
    };
    a.prepend(retour);
    a.scrollTop = 0;
  }

  async function ouvrir(id) {
    choisi = id;
    const a = el("donjon-fiche");
    a.hidden = false;
    afficherListe();
    a.innerHTML = '<p class="aide">Chargement de la fiche…</p>';
    try {
      const fiche = await invoke("donjon_fiche", { id });
      if (choisi !== id || a.hidden) return;
      afficherFiche(fiche);
    } catch (e) {
      if (choisi !== id || a.hidden) return;
      const src = deLaSource(id);
      if (src) {
        // Sans réseau : la fiche de base de La Source (intégrée), avec ta stratégie.
        afficherFiche({ id, nom: src.nom, niveau: src.niveau, niveau_min: 0, salles: 0, entree: src.entree, cle: [], boss: [], monstres: [], succes: [] });
        const n = document.createElement("p");
        n.className = "secours";
        n.textContent = "⚠ DofusDB ne répond pas : fiche réduite (données de La Source intégrées à Kompagnon).";
        a.insertBefore(n, a.firstChild);
      } else afficherErreur(a, String(e), () => ouvrir(id));
    } finally {
      if (choisi === id && !a.hidden) retourGalerie(a);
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
  el("donjons-mode").addEventListener("change", afficherListe);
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
