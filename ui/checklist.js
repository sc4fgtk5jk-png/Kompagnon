// Checklist du jour par perso (v0.48), et tâches de la semaine (remise le jour choisi à minuit).
// Un tableau : une ligne par tâche, une colonne par perso de la team. Un clic coche.
// Tout repart à zéro chaque jour (à minuit chez toi, ou à minuit heure de Paris = serveurs Dofus).
// Sauvegarde : checklist.json dans le dossier des réglages (commande lire_donnees / ecrire_donnees).
(() => {
  const { invoke } = window.__TAURI__.core;
  const ecouter = window.__TAURI__.event.listen;
  const $ = (id) => document.getElementById(id);

  const TACHES_DE_BASE = [
    { id: "almanax", nom: "Almanax", icone: "📜" },
    { id: "koli", nom: "Kolizéum", icone: "⚔" },
    { id: "repetables", nom: "Quêtes répétables", icone: "↻" },
    { id: "chasse", nom: "Chasse au trésor", icone: "🗺" },
  ];
  const JOURS_GARDES = 30;

  let donnees = null;   // contenu de checklist.json
  let persos = [];      // noms des persos de la team, dans l'ordre
  let gestion = false;  // panneau « Gérer les tâches » ouvert
  let offrande = window.__offrandeDuJour || "";  // offrande de l'almanax du jour (affichée à côté de la tâche)

  // ---------- Jour ----------

  function cleDate(d, fuseau) {
    // AAAA-MM-JJ dans le fuseau voulu (Paris) ou celui du PC.
    if (fuseau) {
      const p = new Intl.DateTimeFormat("fr-CA", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
      return p.slice(0, 10);
    }
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function jourActuel() {
    return cleDate(window.__maintenant ? window.__maintenant() : new Date(), donnees && donnees.remise === "paris" ? "Europe/Paris" : null);
  }
  // Jour de la remise hebdo (0 = dimanche … 6 = samedi) ; lundi par défaut, réglable.
  const NOMS_JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  // Date (AAAA-MM-JJ) de la dernière remise hebdo, celle de cette semaine.
  function semaineActuelle() {
    const [a, m, j] = jourActuel().split("-").map(Number);
    const d = new Date(Date.UTC(a, m - 1, j));
    const recul = (d.getUTCDay() - donnees.remiseHebdo + 7) % 7;
    d.setUTCDate(d.getUTCDate() - recul);
    return d.toISOString().slice(0, 10);
  }
  // Millisecondes avant le prochain minuit (heure du PC ou de Paris).
  function avantMinuit() {
    const d = window.__maintenant ? window.__maintenant() : new Date();
    let h = d.getHours(), mi = d.getMinutes(), se = d.getSeconds();
    if (donnees && donnees.remise === "paris") {
      const p = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d);
      const v = (t) => Number((p.find((x) => x.type === t) || {}).value || 0);
      h = v("hour"); mi = v("minute"); se = v("second");
    }
    return (86400 - (h * 3600 + mi * 60 + se)) * 1000;
  }
  function avantRemiseHebdo() {
    const [a, m, j] = jourActuel().split("-").map(Number);
    const jour = new Date(Date.UTC(a, m - 1, j)).getUTCDay();
    const jours = (donnees.remiseHebdo - jour + 7) % 7 || 7; // aujourd'hui = jour de remise : la prochaine est dans 7 jours
    return avantMinuit() + (jours - 1) * 86400000;
  }
  function duree(ms) {
    const min = Math.max(0, Math.floor(ms / 60000));
    const j = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), mn = min % 60;
    if (j) return j + " j " + h + " h";
    if (h) return h + " h " + String(mn).padStart(2, "0");
    return mn + " min";
  }
  function jourPrecedent(cle) {
    const [a, m, j] = cle.split("-").map(Number);
    const d = new Date(Date.UTC(a, m - 1, j - 1));
    return d.toISOString().slice(0, 10);
  }

  // ---------- Données ----------

  function nouvelId() {
    return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function reparer(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) d = {};
    if (d.remise !== "paris") d.remise = "local";
    if (!Number.isInteger(d.remiseHebdo) || d.remiseHebdo < 0 || d.remiseHebdo > 6) d.remiseHebdo = 1;
    if (!d.faitSemaine || typeof d.faitSemaine !== "object" || Array.isArray(d.faitSemaine)) d.faitSemaine = {};
    for (const k of Object.keys(d.faitSemaine)) if (!Array.isArray(d.faitSemaine[k])) delete d.faitSemaine[k];
    if (typeof d.semaine !== "string") d.semaine = "";
    if (!Array.isArray(d.taches)) d.taches = [];
    d.taches = d.taches.filter((t) => t && typeof t.id === "string" && typeof t.nom === "string" && t.nom.trim());
    // Les tâches de base sont toujours là (on peut les masquer, pas les supprimer).
    TACHES_DE_BASE.forEach((b, i) => {
      if (!d.taches.some((t) => t.id === b.id)) d.taches.splice(Math.min(i, d.taches.length), 0, { id: b.id, nom: b.nom, base: true, active: true, exclus: [] });
    });
    for (const t of d.taches) {
      if (typeof t.active !== "boolean") t.active = true;
      if (!Array.isArray(t.exclus)) t.exclus = [];
      t.base = TACHES_DE_BASE.some((b) => b.id === t.id);
      if (t.frequence !== "semaine" || t.base) t.frequence = "jour";
    }
    if (!d.fait || typeof d.fait !== "object" || Array.isArray(d.fait)) d.fait = {};
    for (const k of Object.keys(d.fait)) if (!Array.isArray(d.fait[k])) delete d.fait[k];
    if (!d.historique || typeof d.historique !== "object" || Array.isArray(d.historique)) d.historique = {};
    if (typeof d.jour !== "string") d.jour = "";
    return d;
  }

  function sauver() {
    return invoke("ecrire_donnees", { nom: "checklist", valeur: donnees }).catch((e) => {
      if (typeof message === "function") message("Checklist non enregistrée : " + e, "erreur");
    });
  }

  function tachesActives() {
    return donnees.taches.filter((t) => t.active && t.frequence !== "semaine");
  }
  function tachesSemaine() {
    return donnees.taches.filter((t) => t.active && t.frequence === "semaine");
  }
  // Cases cochées d'un perso : celles du jour ou celles de la semaine selon la tâche.
  function cases(nom, t) {
    const ou = t && t.frequence === "semaine" ? donnees.faitSemaine : donnees.fait;
    return ou[nom] || (ou[nom] = []);
  }
  function concerne(t, nom) {
    return !t.exclus.some((x) => x.toLowerCase() === nom.toLowerCase());
  }
  function estFait(nom, id) {
    const t = donnees.taches.find((x) => x.id === id);
    const ou = t && t.frequence === "semaine" ? donnees.faitSemaine : donnees.fait;
    return (ou[nom] || []).includes(id);
  }
  function bilan(nom) {
    const taches = tachesActives().filter((t) => concerne(t, nom));
    const faits = taches.filter((t) => estFait(nom, t.id)).length;
    return [faits, taches.length];
  }

  // Nouveau jour : on range le bilan d'hier dans l'historique et on décoche tout.
  function remiseAZeroSiBesoin() {
    const aujourdhui = jourActuel();
    let change = false;
    const semaine = semaineActuelle();
    if (donnees.semaine !== semaine) {
      donnees.faitSemaine = {};
      donnees.semaine = semaine;
      change = true;
    }
    if (donnees.jour === aujourdhui) return change;
    if (donnees.jour && Object.keys(donnees.fait).length) {
      const b = {};
      for (const nom of persos) b[nom] = bilan(nom);
      donnees.historique[donnees.jour] = b;
    }
    const cles = Object.keys(donnees.historique).sort();
    while (cles.length > JOURS_GARDES) delete donnees.historique[cles.shift()];
    donnees.fait = {};
    donnees.jour = aujourdhui;
    return true;
  }

  // Série : nombre de jours d'affilée où ce perso a tout bouclé (aujourd'hui compte s'il est fini).
  function serie(nom) {
    let n = 0;
    const [f, t] = bilan(nom);
    if (t > 0 && f === t) n = 1;
    let jour = jourPrecedent(donnees.jour);
    for (;;) {
      const b = donnees.historique[jour] && donnees.historique[jour][nom];
      if (!b || b[1] === 0 || b[0] < b[1]) break;
      n++;
      jour = jourPrecedent(jour);
    }
    return n;
  }

  // ---------- Actions ----------

  function basculer(nom, id) {
    const tache = donnees.taches.find((x) => x.id === id);
    const liste = cases(nom, tache);
    const i = liste.indexOf(id);
    if (i >= 0) liste.splice(i, 1);
    else liste.push(id);
    const [f, t] = bilan(nom);
    if (i < 0 && tache && tache.frequence !== "semaine" && t > 0 && f === t && typeof message === "function") message(`${nom} a bouclé sa journée ✓`);
    sauver();
    afficher();
  }

  function basculerConcerne(t, nom) {
    if (concerne(t, nom)) {
      t.exclus.push(nom);
      const l = cases(nom, t);
      if (l && l.includes(t.id)) l.splice(l.indexOf(t.id), 1);
    } else {
      t.exclus = t.exclus.filter((x) => x.toLowerCase() !== nom.toLowerCase());
    }
    sauver();
    afficher();
  }

  function toutCocher(nom) {
    const taches = tachesActives().filter((t) => concerne(t, nom));
    const tout = taches.every((t) => estFait(nom, t.id));
    donnees.fait[nom] = tout ? [] : taches.map((t) => t.id);
    if (!tout && typeof message === "function") message(`${nom} a bouclé sa journée ✓`);
    sauver();
    afficher();
  }

  function ajouterTache(nom, frequence) {
    nom = nom.trim().slice(0, 60);
    if (!nom) return;
    if (donnees.taches.some((t) => t.nom.toLowerCase() === nom.toLowerCase())) {
      if (typeof message === "function") message(`« ${nom} » est déjà dans la liste.`, "erreur");
      return;
    }
    donnees.taches.push({ id: nouvelId(), nom, base: false, active: true, exclus: [], frequence: frequence === "semaine" ? "semaine" : "jour" });
    sauver();
    afficher();
  }

  function supprimerTache(t) {
    donnees.taches = donnees.taches.filter((x) => x !== t);
    for (const nom of Object.keys(donnees.fait)) donnees.fait[nom] = donnees.fait[nom].filter((id) => id !== t.id);
    for (const nom of Object.keys(donnees.faitSemaine)) donnees.faitSemaine[nom] = donnees.faitSemaine[nom].filter((id) => id !== t.id);
    sauver();
    afficher();
  }

  function deplacerTache(t, pas) {
    const i = donnees.taches.indexOf(t);
    const j = i + pas;
    if (j < 0 || j >= donnees.taches.length) return;
    [donnees.taches[i], donnees.taches[j]] = [donnees.taches[j], donnees.taches[i]];
    sauver();
    afficher();
  }

  // ---------- Affichage ----------

  function el(tag, classe, texte) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texte != null) e.textContent = texte;
    return e;
  }

  function afficher() {
    const zone = $("checklist");
    if (!zone || !donnees) return;
    zone.innerHTML = "";
    const resume = $("checklist-resume");

    if (persos.length === 0) {
      zone.append(el("div", "vide", "Ajoute d'abord tes persos dans « Ma team » : chacun aura sa colonne."));
      if (resume) resume.textContent = "";
    } else {
      const taches = tachesActives();
      const table = el("table", "ck-table");
      const thead = el("thead");
      const tr = el("tr");
      tr.append(el("th", "ck-tache-titre", ""));
      let bouclés = 0;
      for (const nom of persos) {
        const [f, t] = bilan(nom);
        const fini = t > 0 && f === t;
        if (fini) bouclés++;
        const th = el("th", "ck-perso" + (fini ? " fini" : ""));
        const b = el("button", "ck-entete");
        b.title = `${nom} : ${f}/${t} fait. Clic = tout cocher / tout décocher`;
        b.append(el("span", "ck-nom", nom));
        const prog = el("span", "ck-prog", fini ? "✓ fini" : `${f}/${t}`);
        b.append(prog);
        const s = serie(nom);
        if (s >= 2) {
          const fl = el("span", "ck-serie", `🔥${s}`);
          fl.title = `${s} jours d'affilée tout bouclé`;
          b.append(fl);
        }
        const barre = el("span", "ck-jauge");
        const rempli = el("span");
        rempli.style.width = (t ? Math.round((f / t) * 100) : 0) + "%";
        barre.append(rempli);
        b.append(barre);
        b.addEventListener("click", () => toutCocher(nom));
        th.append(b);
        tr.append(th);
      }
      thead.append(tr);
      table.append(thead);

      const tbody = el("tbody");
      const ligneTache = (t) => {
        const ligne = el("tr", t.frequence === "semaine" ? "ck-hebdo" : "");        const base = TACHES_DE_BASE.find((b) => b.id === t.id);
        const titre = el("th", "ck-tache");
        titre.append(el("span", "ck-icone", base ? base.icone : "•"));
        titre.append(el("span", null, t.nom));
        if (t.id === "almanax" && offrande) {
          const o = el("span", "ck-detail", offrande);
          o.title = "Offrande du jour";
          titre.append(o);
        }
        ligne.append(titre);
        for (const nom of persos) {
          const td = el("td");
          const c = el("button", "ck-case");
          if (!concerne(t, nom)) {
            c.classList.add("non-concerne");
            c.textContent = "–";
            c.title = `${t.nom} : pas pour ${nom}. Clic droit pour le remettre.`;
            c.addEventListener("click", () => basculerConcerne(t, nom));
          } else {
            const fait = estFait(nom, t.id);
            c.classList.toggle("fait", fait);
            c.textContent = fait ? "✓" : "";
            c.title = `${t.nom} — ${nom} : ${fait ? "fait" : "à faire"}. Clic droit : pas pour ce perso.`;
            c.setAttribute("aria-pressed", String(fait));
            c.addEventListener("click", () => basculer(nom, t.id));
          }
          c.setAttribute("aria-label", `${t.nom} pour ${nom}`);
          c.addEventListener("contextmenu", (e) => { e.preventDefault(); basculerConcerne(t, nom); });
          td.append(c);
          ligne.append(td);
        }
        return ligne;
      };
      for (const t of taches) tbody.append(ligneTache(t));
      if (taches.length === 0) {
        const l = el("tr");
        const c = el("td", "vide", "Aucune tâche affichée : ouvre « Gérer les tâches ».");
        c.colSpan = persos.length + 1;
        l.append(c);
        tbody.append(l);
      }
      // Tâches de la semaine : cochées jusqu'à la remise hebdo.
      const hebdo = tachesSemaine();
      const sep = el("tr", "ck-separation");
      const cs = el("th", "ck-semaine-titre", "🗓 Cette semaine · remise " + NOMS_JOURS[donnees.remiseHebdo] + " à minuit, dans " + duree(avantRemiseHebdo()));
      cs.colSpan = persos.length + 1;
      sep.append(cs);
      tbody.append(sep);
      for (const t of hebdo) tbody.append(ligneTache(t));
      if (hebdo.length === 0) {
        const l = el("tr");
        const c = el("td", "vide", "Aucune tâche de la semaine : ajoute-en dans « Gérer les tâches » (donjon de la semaine, Kolizéum…).");
        c.colSpan = persos.length + 1;
        l.append(c);
        tbody.append(l);
      }
      table.append(tbody);
      zone.append(table);
      if (resume) {
        resume.textContent = localStorage.getItem("langue")==="en"
          ? (bouclés === persos.length && taches.length ? "Your entire team is done for today 🎉" : bouclés + "/" + persos.length + " characters done")
          : bouclés === persos.length && taches.length ? "Toute la team a bouclé sa journée 🎉" : `${bouclés}/${persos.length} perso${persos.length > 1 ? "s" : ""} fini${bouclés > 1 ? "s" : ""}`;
        resume.classList.toggle("tout-fini", bouclés === persos.length && taches.length > 0);
      }
    }

    const rs = $("checklist-resets");
    if (rs) {
      rs.textContent = "⏳ jour : " + duree(avantMinuit()) + " · semaine : " + duree(avantRemiseHebdo());
      rs.title = "Temps avant la remise à zéro du jour (minuit) et de la semaine (" + NOMS_JOURS[donnees.remiseHebdo] + " minuit)";
    }
    if (gestion) zone.append(panneauGestion());
    const bg = $("checklist-gerer");
    if (bg) bg.textContent = gestion ? "Fermer" : "Gérer les tâches";
  }

  function panneauGestion() {
    const p = el("div", "ck-gestion");
    p.append(el("p", "aide", "Coche les tâches à suivre. Les tâches de base peuvent être masquées, les tiennes supprimées. Dans le tableau, un clic droit sur une case met « pas pour ce perso » (par exemple pas de Kolizéum pour une mule)."));
    donnees.taches.forEach((t, i) => {
      const l = el("div", "ck-ligne-gestion");
      const lab = el("label", "case");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = t.active;
      cb.addEventListener("change", () => { t.active = cb.checked; sauver(); afficher(); });
      lab.append(cb, document.createTextNode(" " + t.nom));
      l.append(lab);
      if (t.exclus.length) l.append(el("span", "ck-detail", "pas pour : " + t.exclus.join(", ")));
      if (!t.base) {
        const f = el("select", "ck-frequence");
        for (const [v, txt] of [["jour", "chaque jour"], ["semaine", "chaque semaine"]]) { const o = el("option", null, txt); o.value = v; f.append(o); }
        f.value = t.frequence;
        f.title = "Remise à zéro de cette tâche";
        f.addEventListener("change", () => { t.frequence = f.value; for (const nom of persos) { const a = (donnees.fait[nom] || []), b = (donnees.faitSemaine[nom] || []); donnees.fait[nom] = a.filter((x) => x !== t.id); donnees.faitSemaine[nom] = b.filter((x) => x !== t.id); } sauver(); afficher(); });
        l.append(f);
      }
      const actions = el("span", "ck-actions");
      const haut = el("button", "icone", "↑");
      haut.title = "Monter";
      haut.disabled = i === 0;
      haut.addEventListener("click", () => deplacerTache(t, -1));
      const bas = el("button", "icone", "↓");
      bas.title = "Descendre";
      bas.disabled = i === donnees.taches.length - 1;
      bas.addEventListener("click", () => deplacerTache(t, 1));
      actions.append(haut, bas);
      if (!t.base) {
        const sup = el("button", "icone", "✕");
        sup.title = "Supprimer cette tâche";
        sup.addEventListener("click", () => supprimerTache(t));
        actions.append(sup);
      }
      l.append(actions);
      p.append(l);
    });
    const ajout = el("form", "ck-ajout");
    const champ = el("input");
    champ.type = "text";
    champ.id = "checklist-nouvelle";
    champ.placeholder = "Nouvelle tâche (ex. : Donjon du jour, Enclos, Métier…)";
    champ.maxLength = 60;
    const freq = el("select");
    freq.id = "checklist-nouvelle-frequence";
    for (const [v, txt] of [["jour", "chaque jour"], ["semaine", "chaque semaine"]]) { const o = el("option", null, txt); o.value = v; freq.append(o); }
    const ok = el("button", null, "Ajouter");
    ok.type = "submit";
    ajout.append(champ, freq, ok);
    ajout.addEventListener("submit", (e) => { e.preventDefault(); ajouterTache(champ.value, freq.value); setTimeout(() => { const c = $("checklist-nouvelle"); if (c) c.focus(); }, 0); });
    p.append(ajout);

    const rz = el("div", "ck-remise");
    rz.append(el("label", null, "Remise à zéro :"));
    const sel = el("select");
    sel.id = "checklist-remise";
    for (const [v, t] of [["local", "à minuit, heure de mon PC"], ["paris", "à minuit, heure de Paris (serveurs Dofus)"]]) {
      const o = el("option", null, t);
      o.value = v;
      sel.append(o);
    }
    sel.value = donnees.remise;
    sel.addEventListener("change", () => {
      donnees.remise = sel.value;
      // On garde les cases du jour : seul le moment de la prochaine remise change.
      donnees.jour = jourActuel();
      sauver();
      afficher();
    });
    rz.append(sel);
    rz.append(el("label", null, "Semaine :"));
    const jh = el("select");
    jh.id = "checklist-remise-hebdo";
    NOMS_JOURS.forEach((n, i) => { const o = el("option", null, n + " à minuit"); o.value = String(i); jh.append(o); });
    jh.value = String(donnees.remiseHebdo);
    jh.title = "Jour où les tâches de la semaine se décochent";
    jh.addEventListener("change", () => {
      donnees.remiseHebdo = Number(jh.value);
      donnees.semaine = semaineActuelle(); // on garde les cases cochées cette semaine
      sauver();
      afficher();
    });
    rz.append(jh);
    p.append(rz);
    return p;
  }

  // ---------- Démarrage ----------

  function prendrePersos(config) {
    persos = ((config && config.persos) || []).map((p) => p.nom).filter((n) => n && n.trim());
  }

  async function demarrer() {
    if (!$("checklist")) return;
    try {
      const [d, config] = await Promise.all([
        invoke("lire_donnees", { nom: "checklist" }),
        invoke("lire_config"),
      ]);
      donnees = reparer(d);
      prendrePersos(config);
    } catch (e) {
      donnees = reparer({});
    }
    if (remiseAZeroSiBesoin()) sauver();
    afficher();

    const bg = $("checklist-gerer");
    if (bg) bg.addEventListener("click", () => { gestion = !gestion; afficher(); });
    ecouter("config-maj", (e) => {
      const avant = persos.join("|");
      prendrePersos(e.payload);
      if (persos.join("|") !== avant) afficher();
    });
    window.addEventListener("almanax-du-jour", (e) => {
      offrande = e.detail || "";
      afficher();
    });
    // Appli laissée ouverte après minuit : remise à zéro toute seule.
    setInterval(() => {
      if (remiseAZeroSiBesoin()) { sauver(); afficher(); }
      else {
        const rs = $("checklist-resets");
        if (rs && donnees) rs.textContent = "⏳ jour : " + duree(avantMinuit()) + " · semaine : " + duree(avantRemiseHebdo());
      }
    }, 30000);
  }

  window.__checklist = { remiseAZeroSiBesoin: () => { const r = remiseAZeroSiBesoin(); if (r) { sauver(); afficher(); } return r; } };
  demarrer();
})();
