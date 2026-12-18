// Équipe par code (feuille de route 0.58), onglet Équipe. Relais : ntfy (choix de Kevin).
// Créer (admin) ou rejoindre avec un code de 8 caractères, valider les demandes, présence,
// pause du partage, perso déclaré, vue Groupe, rendez-vous, aide, messages préfabriqués.
// Rien n'est envoyé au jeu ; les étapes partagées sont celles que TU valides dans le guide.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-equipe-code")) return;
  const { invoke } = window.__TAURI__.core;
  const listen = window.__TAURI__.event.listen;
  let etat = null;
  const PRESENCES = { en_ligne: ["🟢", "en ligne"], pause: ["🟡", "en pause"], hors_ligne: ["⚪", "hors ligne"] };
  const DUREES = [[1, "1 heure"], [24, "24 heures"], [168, "7 jours"], [0, "sans limite"]];

  const dire = (t, type) => { if (typeof message === "function") message(t, type); };
  const cree = (tag, classe, texte) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texte != null) e.textContent = texte; return e; };
  function bouton(texte, action, classe, titre) {
    const b = cree("button", classe || "", texte);
    if (titre) b.title = titre;
    b.addEventListener("click", async () => {
      b.disabled = true;
      try { await action(); } catch (e) { dire(String(e), "erreur"); }
      b.disabled = false;
    });
    return b;
  }
  async function persos() {
    try { return ((await invoke("lire_config")).persos || []).map((p) => p.nom).filter(Boolean); } catch (_) { return []; }
  }
  function choixPerso(liste, valeur) {
    const s = cree("select");
    s.append(new Option("(perso non déclaré)", ""));
    for (const n of liste) s.append(new Option(n, n));
    s.value = valeur || "";
    return s;
  }
  const memoire = { get pseudo() { return localStorage.getItem("equipe-pseudo") || ""; }, set pseudo(v) { try { localStorage.setItem("equipe-pseudo", v); } catch (_) {} } };

  async function afficher() {
    const z = $("equipe-code");
    z.innerHTML = "";
    const liste = await persos();
    if (!etat || !etat.actif) return afficherAccueil(z, liste);
    if (etat.en_attente) {
      z.append(cree("p", "equipe-attente", "⏳ Demande envoyée : l'administrateur de l'équipe doit l'accepter."));
      z.append(bouton("Annuler", async () => { etat = await invoke("equipe_quitter"); afficher(); }));
      afficherFil(z);
      return;
    }
    afficherGroupe(z, liste);
  }

  function afficherAccueil(z, liste) {
    const grille = cree("div", "equipe-accueil");
    // Créer
    const c = cree("div", "equipe-carte");
    c.append(cree("h3", "", "Créer une équipe"));
    const pseudo1 = cree("input"); pseudo1.placeholder = "Ton pseudo"; pseudo1.value = memoire.pseudo; pseudo1.id = "equipe-pseudo-creer";
    const perso1 = choixPerso(liste, liste[0]);
    const duree = cree("select"); duree.id = "equipe-duree";
    for (const [h, t] of DUREES) duree.append(new Option("Code valable " + t, h));
    duree.value = "24";
    const limite = cree("select"); limite.id = "equipe-limite";
    for (const n of [2, 4, 6, 8, 12, 16]) limite.append(new Option(n + " membres au plus", n));
    limite.value = "8";
    c.append(pseudo1, perso1, duree, limite, bouton("Créer et avoir un code", async () => {
      memoire.pseudo = pseudo1.value.trim();
      etat = await invoke("equipe_creer", { nom: pseudo1.value, perso: perso1.value, dureeH: Number(duree.value), limite: Number(limite.value) });
      afficher();
    }, "principal", "Tu deviens l'administrateur : tu valides qui entre"));
    // Rejoindre
    const r = cree("div", "equipe-carte");
    r.append(cree("h3", "", "Rejoindre avec un code"));
    const code = cree("input"); code.placeholder = "Ex. K7M2-9QXP"; code.id = "equipe-code-saisi"; code.maxLength = 9; code.autocomplete = "off";
    code.addEventListener("input", () => {
      const l = code.value.toUpperCase().replace(/[^A-Z2-9]/g, "").replace(/[OI]/g, "").slice(0, 8);
      code.value = l.length > 4 ? l.slice(0, 4) + "-" + l.slice(4) : l;
    });
    const pseudo2 = cree("input"); pseudo2.placeholder = "Ton pseudo"; pseudo2.value = memoire.pseudo; pseudo2.id = "equipe-pseudo-rejoindre";
    const perso2 = choixPerso(liste, liste[0]);
    r.append(code, pseudo2, perso2, bouton("Demander à entrer", async () => {
      memoire.pseudo = pseudo2.value.trim();
      etat = await invoke("equipe_rejoindre", { code: code.value, nom: pseudo2.value, perso: perso2.value });
      afficher();
    }, "principal"));
    grille.append(c, r);
    z.append(grille);
    z.append(cree("p", "aide", "Une seule équipe à la fois. Le code se tape (pas de lien) ; pas de 0, O, 1 ni I pour éviter les confusions."));
  }

  function afficherGroupe(z, liste) {
    // En-tête : code (admin), pause, perso déclaré.
    const tete = cree("div", "equipe-tete");
    if (etat.code) {
      const c = cree("span", "equipe-le-code", etat.code);
      c.title = "Code de l'équipe : donne-le à tes amis (ils le tapent dans Kompagnon)";
      tete.append("Code : ", c, bouton("📋", async () => { await invoke("copier", { texte: etat.code }); dire("Code copié."); }, "lien", "Copier le code"));
    }
    if (etat.admin) {
      tete.append(" ", bouton("↻ Nouveau code", async () => { etat = await invoke("equipe_regenerer", { dureeH: 24 }); afficher(); dire("Nouveau code : l'ancien ne permet plus d'entrer. Les membres suivent tout seuls."); }, "lien", "L'ancien code ne permet plus d'entrer"));
      if (etat.expire) tete.append(cree("span", "aide", " · valable jusqu'à " + new Date(etat.expire * 1000).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })));
    }
    z.append(tete);
    const outils = cree("div", "equipe-outils");
    const pause = cree("label", "case");
    const cp = cree("input"); cp.type = "checkbox"; cp.id = "equipe-pause"; cp.checked = !!etat.pause;
    cp.addEventListener("change", async () => { etat = await invoke("equipe_pause", { pause: cp.checked }); afficher(); });
    pause.append(cp, " Pause du partage");
    const moi = (etat.membres || []).find((m) => m.moi) || {};
    const perso = choixPerso(liste, moi.perso);
    perso.id = "equipe-mon-perso";
    perso.title = "Le perso que tu joues (déclaré par toi)";
    perso.addEventListener("change", async () => { etat = await invoke("equipe_perso", { perso: perso.value }); afficher(); });
    outils.append(pause, " Je joue : ", perso, " ", bouton("Quitter l'équipe", async () => { etat = await invoke("equipe_quitter"); afficher(); }, "lien"));
    z.append(outils);

    // Demandes en attente (admin).
    if (etat.admin && etat.demandes && etat.demandes.length) {
      const d = cree("div", "equipe-demandes");
      d.append(cree("b", "", "Demandes pour entrer :"));
      for (const x of etat.demandes) {
        const l = cree("div", "equipe-demande");
        l.append(cree("span", "", x.nom + (x.perso ? " (" + x.perso + ")" : "")),
          bouton("✔ Accepter", async () => { etat = await invoke("equipe_accepter", { id: x.id, oui: true }); afficher(); }, "principal"),
          bouton("✕ Refuser", async () => { etat = await invoke("equipe_accepter", { id: x.id, oui: false }); afficher(); }, "lien"));
        d.append(l);
      }
      z.append(d);
    }

    // Vue Groupe.
    const ul = cree("ul", "equipe-membres");
    for (const m of etat.membres || []) {
      const li = cree("li", "equipe-membre " + m.presence);
      const [pt, lib] = PRESENCES[m.presence] || PRESENCES.hors_ligne;
      const p = cree("span", "equipe-presence", pt); p.title = lib;
      li.append(p, cree("b", "", m.nom + (m.moi ? " (moi)" : "")), m.admin ? cree("span", "aide", " 👑") : "", m.perso ? cree("span", "aide", " · " + m.perso) : "");
      const e = m.etape;
      if (e && e.quete) li.append(cree("div", "equipe-etape", "📜 " + e.quete + (e.etape ? " · étape " + e.etape + (e.etapes ? "/" + e.etapes : "") : "") + (e.texte ? " · " + e.texte : "")));
      if (etat.admin && !m.moi) li.append(bouton("✕", async () => { etat = await invoke("equipe_expulser", { id: m.id }); afficher(); }, "lien equipe-expulser", "Retirer de l'équipe"));
      ul.append(li);
    }
    z.append(ul);
    const commune = queteCommune();
    if (commune) z.append(cree("p", "equipe-commune", "🤝 Quête en commun : « " + commune.nom + " » (" + commune.n + " membres dessus)"));

    // Messages : préfabriqués, rendez-vous, aide.
    const msg = cree("div", "equipe-messages");
    for (const t of etat.prefabriques || []) msg.append(bouton(t, () => invoke("equipe_message", { genre: "msg", texte: t }).then(() => dire("Envoyé à l'équipe.")), "puce"));
    msg.append(bouton("📍 Rendez-vous ici", async () => {
      const p = await invoke("position_actuelle", {});
      if (!p || !Number.isFinite(p.x)) throw "Position inconnue : active la lecture de position ou utilise 📍 sur la carte.";
      await invoke("equipe_message", { genre: "rdv", x: p.x, y: p.y });
      dire(`Rendez-vous [${p.x},${p.y}] envoyé.`);
    }, "puce"));
    msg.append(bouton("🆘 Demander de l'aide", async () => {
      let p = null;
      try { p = await invoke("position_actuelle", {}); } catch (_) {}
      await invoke("equipe_message", { genre: "aide", x: p && Number.isFinite(p.x) ? p.x : null, y: p && Number.isFinite(p.y) ? p.y : null });
      dire("Demande d'aide envoyée.");
    }, "puce"));
    z.append(msg);
    afficherFil(z);
    publierDrapeaux();
  }

  function queteCommune() {
    const n = {};
    for (const m of (etat && etat.membres) || []) if (m.etape && m.etape.quete_id) {
      const k = m.etape.quete_id;
      n[k] = n[k] || { nom: m.etape.quete, n: 0 };
      n[k].n++;
    }
    const best = Object.values(n).sort((a, b) => b.n - a.n)[0];
    return best && best.n >= 2 ? best : null;
  }

  function afficherFil(z) {
    const fil = (etat && etat.fil) || [];
    if (!fil.length) return;
    const ul = cree("ul", "equipe-fil");
    for (const f of fil.slice().reverse().slice(0, 10)) {
      const li = cree("li");
      const h = f.temps ? new Date(f.temps * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) + " " : "";
      if (f.t === "rdv") {
        li.append(h + (f.nom || "?") + " : rendez-vous ", bouton(`[${f.x},${f.y}] /travel`, async () => { await invoke("copier", { texte: `/travel ${f.x},${f.y}` }); dire(`/travel ${f.x},${f.y} copié.`); }, "lien"));
      } else if (f.t === "aide") {
        li.append(h + "🆘 " + (f.nom || "?") + " demande de l'aide");
        if (Number.isFinite(f.x)) li.append(" ", bouton(`[${f.x},${f.y}] /travel`, async () => { await invoke("copier", { texte: `/travel ${f.x},${f.y}` }); }, "lien"));
      } else if (f.t === "marque") {
        li.append(h + "📌 " + (f.nom || "?") + " montre ", bouton(`[${f.x},${f.y}] /travel`, async () => { await invoke("copier", { texte: `/travel ${f.x},${f.y}` }); dire(`/travel ${f.x},${f.y} copié.`); }, "lien"));
      } else if (f.t === "refuse") li.append("✕ Demande refusée" + (f.raison ? " : " + f.raison : ""));
      else if (f.t === "expulse") li.append("✕ Tu as été retiré de l'équipe.");
      else li.append(h + (f.nom || "?") + " : " + (f.texte || ""));
      ul.append(li);
    }
    z.append(ul);
  }

  // Drapeaux croisés : l'objectif de chaque membre sur ta mini-map (+ marqueurs partagés).
  function publierDrapeaux() {
    const marques = ((etat && etat.fil) || []).filter((f) => (f.t === "marque" || f.t === "rdv") && Number.isFinite(f.x)).slice(-10)
      .map((f) => ({ x: f.x, y: f.y, nom: f.nom, texte: f.t === "rdv" ? "rendez-vous" : f.texte || "", temps: f.temps || 0 }));
    try {
      const t = JSON.stringify(marques);
      if (localStorage.getItem("carte-marqueurs-equipe") !== t) localStorage.setItem("carte-marqueurs-equipe", t);
    } catch (_) {}
    const l = [];
    for (const m of (etat && etat.membres) || []) {
      const e = m.etape;
      if (m.moi || !e || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
      l.push({ x: e.x, y: e.y, monde: e.monde || 1, texte: e.texte || "", quete: e.quete || "", perso: m.nom, couleur: "#5fe0c8", equipe: true });
    }
    try {
      const t = JSON.stringify(l);
      if (localStorage.getItem("carte-objectifs-equipe") !== t) localStorage.setItem("carte-objectifs-equipe", t);
    } catch (_) {}
  }

  async function charger() {
    try { etat = await invoke("equipe_etat"); } catch (_) {}
    afficher();
  }
  try {
    listen("equipe-maj", (e) => {
      const avant = JSON.stringify(etat);
      etat = e.payload;
      if (JSON.stringify(etat) !== avant) afficher();
    });
    listen("equipe-message", (e) => {
      const m = e.payload || {};
      if (m.t === "rdv") dire(`📍 Rendez-vous de l'équipe en [${m.x},${m.y}] (Onglet Équipe pour copier le /travel).`);
      else if (m.t === "aide") dire("🆘 Un membre de l'équipe demande de l'aide.", "erreur");
      else if (m.t === "marque") dire(`📌 Un membre de l'équipe montre [${m.x},${m.y}] sur la carte.`);
      else if (m.texte) dire("Équipe : " + m.texte);
    });
  } catch (_) {}
  window.__equipe = { charger };
  charger();
})();
