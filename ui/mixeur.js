// Mixeur de son : la fenêtre Dofus devant garde son volume, les autres baissent en douceur.
// Le cœur Rust (son.rs) règle le mélangeur de volume de Windows ; cette page règle les
// curseurs, les profils par perso, la pause, et montre le volume actuel de chaque perso.
// Tout s'applique tout de suite, sans « Enregistrer ». Rien n'est envoyé au jeu.
(function () {
  const el = (id) => document.getElementById(id);
  if (!el("section-mixeur")) return;
  let etatMixeur = { pause: false, persos: [] };
  let pret = false;

  const cfg = () => (typeof config !== "undefined" ? config : {});
  const meme = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

  function profil(nom) {
    const persos = cfg().mixeur_persos || {};
    const cle = Object.keys(persos).find((k) => meme(k, nom));
    return cle ? persos[cle] : null;
  }

  function niveauGeneral() {
    const n = cfg().mixeur_niveau;
    return Number.isFinite(n) ? n : 15;
  }

  function afficherReglages() {
    const c = cfg();
    el("mixeur-actif").checked = c.mixeur_actif !== false;
    el("mixeur-niveau").value = niveauGeneral();
    el("mixeur-niveau-valeur").textContent = niveauGeneral() + " %";
    const f = Number.isFinite(c.mixeur_fondu_ms) ? c.mixeur_fondu_ms : 200;
    el("mixeur-fondu").value = f;
    el("mixeur-fondu-valeur").textContent = f + " ms";
    el("section-mixeur").classList.toggle("coupe", c.mixeur_actif === false);
    afficherPause();
  }

  function afficherPause() {
    const b = el("mixeur-pause");
    b.textContent = etatMixeur.pause ? "▶ Reprendre" : "⏸ Pause";
    b.classList.toggle("en-pause", !!etatMixeur.pause);
  }

  async function envoyerReglages(texte) {
    const c = cfg();
    c.mixeur_actif = el("mixeur-actif").checked;
    c.mixeur_niveau = parseInt(el("mixeur-niveau").value, 10) || 0;
    c.mixeur_fondu_ms = parseInt(el("mixeur-fondu").value, 10) || 200;
    el("section-mixeur").classList.toggle("coupe", !c.mixeur_actif);
    try {
      await invoke("reglage_mixeur", { actif: c.mixeur_actif, niveau: c.mixeur_niveau, fonduMs: c.mixeur_fondu_ms });
      if (texte && typeof message === "function") message(texte);
    } catch (e) {
      if (typeof message === "function") message(e, "erreur");
    }
  }

  async function envoyerProfil(nom, jamais, niveau) {
    const c = cfg();
    c.mixeur_persos = c.mixeur_persos || {};
    for (const k of Object.keys(c.mixeur_persos)) if (meme(k, nom)) delete c.mixeur_persos[k];
    if (jamais || niveau !== null) c.mixeur_persos[nom] = { jamais_baisser: jamais, niveau };
    try {
      await invoke("reglage_mixeur_perso", { nom, jamaisBaisser: jamais, niveau });
    } catch (e) {
      if (typeof message === "function") message(e, "erreur");
    }
    afficherPersos();
  }

  // Persos connectés (ceux qui ont une fenêtre Dofus ouverte), dans l'ordre de la team.
  function persosAffiches() {
    if (typeof persosConnectes === "function") return persosConnectes().map(({ p }) => p.nom);
    return (cfg().persos || []).map((p) => p.nom);
  }

  function afficherPersos() {
    const zone = el("mixeur-persos");
    zone.replaceChildren();
    const noms = persosAffiches();
    if (!noms.length) {
      const v = document.createElement("div");
      v.className = "vide";
      v.textContent = "Connecte tes persos : chacun aura ici sa ligne de volume.";
      zone.append(v);
      return;
    }
    for (const nom of noms) {
      const p = profil(nom) || {};
      const vu = etatMixeur.persos.find((e) => meme(e.perso, nom));
      const ligne = document.createElement("div");
      ligne.className = "mixeur-ligne" + (vu && vu.devant ? " devant" : "");
      ligne.dataset.perso = nom;

      const n = document.createElement("span");
      n.className = "nom-perso";
      n.textContent = (vu && vu.devant ? "🔊 " : "") + nom;
      n.title = vu ? `${nom} : ${vu.pourcent} % de son volume` : `${nom} : pas encore de son (la ligne s'anime au premier son du jeu)`;

      const jauge = document.createElement("span");
      jauge.className = "mixeur-jauge";
      const plein = document.createElement("span");
      plein.style.width = (vu ? vu.pourcent : 0) + "%";
      jauge.append(plein);
      jauge.title = vu ? vu.pourcent + " %" : "Pas encore de son";

      const choix = document.createElement("select");
      choix.title = "Volume de ce perso quand il est en arrière-plan";
      const general = document.createElement("option");
      general.value = "";
      general.textContent = `Général (${niveauGeneral()} %)`;
      choix.append(general);
      for (let v = 0; v <= 50; v += 5) {
        const o = document.createElement("option");
        o.value = String(v);
        o.textContent = v === 0 ? "Muet" : v + " %";
        choix.append(o);
      }
      choix.value = Number.isFinite(p.niveau) ? String(p.niveau) : "";
      choix.disabled = !!p.jamais_baisser;

      const caseLabel = document.createElement("label");
      caseLabel.className = "case";
      const caseJamais = document.createElement("input");
      caseJamais.type = "checkbox";
      caseJamais.checked = !!p.jamais_baisser;
      caseLabel.append(caseJamais, " Toujours entendre");
      caseLabel.title = "Ce perso garde son volume même en arrière-plan";

      const niveauChoisi = () => (choix.value === "" ? null : parseInt(choix.value, 10));
      choix.addEventListener("change", () => envoyerProfil(nom, caseJamais.checked, niveauChoisi()));
      caseJamais.addEventListener("change", () => envoyerProfil(nom, caseJamais.checked, niveauChoisi()));

      ligne.append(n, jauge, choix, caseLabel);
      zone.append(ligne);
    }
  }

  // Met à jour les jauges sans reconstruire les lignes (pour ne pas fermer un menu ouvert).
  function rafraichirJauges() {
    const lignes = el("mixeur-persos").querySelectorAll(".mixeur-ligne");
    if (lignes.length !== persosAffiches().length) return afficherPersos();
    for (const ligne of lignes) {
      const nom = ligne.dataset.perso;
      const vu = etatMixeur.persos.find((e) => meme(e.perso, nom));
      ligne.classList.toggle("devant", !!(vu && vu.devant));
      ligne.querySelector(".mixeur-jauge > span").style.width = (vu ? vu.pourcent : 0) + "%";
      ligne.querySelector(".mixeur-jauge").title = vu ? vu.pourcent + " %" : "Pas encore de son";
      ligne.querySelector(".nom-perso").textContent = (vu && vu.devant ? "🔊 " : "") + nom;
    }
  }

  async function chargerEtat() {
    try {
      etatMixeur = await invoke("etat_mixeur");
    } catch (_) {
      return;
    }
    afficherPause();
    rafraichirJauges();
  }

  function brancher() {
    el("mixeur-actif").addEventListener("change", () =>
      envoyerReglages(el("mixeur-actif").checked ? "Mixeur de son : activé." : "Mixeur de son : coupé, toutes les fenêtres Dofus ont leur volume."));
    el("mixeur-niveau").addEventListener("input", () => {
      el("mixeur-niveau-valeur").textContent = el("mixeur-niveau").value + " %";
    });
    el("mixeur-niveau").addEventListener("change", async () => {
      await envoyerReglages();
      afficherPersos();
    });
    el("mixeur-fondu").addEventListener("input", () => {
      el("mixeur-fondu-valeur").textContent = el("mixeur-fondu").value + " ms";
    });
    el("mixeur-fondu").addEventListener("change", () => envoyerReglages());
    el("mixeur-pause").addEventListener("click", async () => {
      try {
        etatMixeur.pause = await invoke("pause_mixeur", { pause: !etatMixeur.pause });
        afficherPause();
        if (typeof message === "function") message(etatMixeur.pause ? "Mixeur en pause : toutes les fenêtres Dofus ont leur volume." : "Mixeur relancé.");
      } catch (e) {
        if (typeof message === "function") message(e, "erreur");
      }
    });
  }

  async function demarrerMixeur() {
    // Attend que app.js ait lu les réglages.
    for (let i = 0; i < 60 && !(cfg().persos && "mixeur_niveau" in cfg()); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    brancher();
    afficherReglages();
    afficherPersos();
    pret = true;
    await chargerEtat();
    try {
      await listen("mixeur-pause", (e) => {
        etatMixeur.pause = !!e.payload;
        afficherPause();
      });
      await listen("config-maj", (e) => {
        const c = cfg();
        for (const k of ["mixeur_actif", "mixeur_niveau", "mixeur_fondu_ms", "mixeur_persos"]) {
          if (e.payload && e.payload[k] !== undefined) c[k] = e.payload[k];
        }
        afficherReglages();
        afficherPersos();
      });
    } catch (_) {}
    // Les jauges bougent en direct quand la section est à l'écran.
    setInterval(() => {
      if (pret && !document.hidden && el("section-mixeur").offsetParent !== null) chargerEtat();
    }, 1000);
  }

  window.addEventListener("load", demarrerMixeur);
})();
