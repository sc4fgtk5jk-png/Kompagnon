// Gardien de la team, temps de jeu par perso, rappel de pause et anti-veille.
// Le cœur Rust (surveillance.rs) regarde la liste des fenêtres toutes les 5 secondes ;
// cette page affiche le résultat et règle les cases. Rien n'est lu dans le jeu.
(function () {
  const el = (id) => document.getElementById(id);
  if (!el("section-temps")) return;
  let vue = "jour";
  let donnees = { jours: [], session_min: 0, anti_veille_actif: false, alertes: [] };
  let cfg = null;

  function jourLocal(decalage = 0) {
    const d = new Date();
    d.setDate(d.getDate() + decalage);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function duree(s) {
    const m = Math.round((s || 0) / 60);
    if (m < 1) return s > 0 ? "< 1 min" : "0 min";
    const h = Math.floor(m / 60), r = m % 60;
    if (!h) return r + " min";
    return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
  }

  function couleurPerso(nom) {
    const p = ((cfg && cfg.persos) || []).find((q) => q.nom.trim().toLowerCase() === nom.trim().toLowerCase());
    return p && /^#[0-9a-f]{6}$/i.test(p.couleur || "") ? p.couleur : "#e6b450";
  }

  function noeud(tag, classe, texte) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texte !== undefined) e.textContent = texte;
    return e;
  }

  // ---------- Temps de jeu ----------
  function lignesDuJour(jour) {
    const j = donnees.jours.find((d) => d.jour === jour);
    return j ? Object.entries(j.persos).map(([nom, c]) => ({ nom, devant: c.devant || 0, connecte: c.connecte || 0 })) : [];
  }

  function lignesSemaine() {
    const total = {};
    for (const j of donnees.jours) {
      for (const [nom, c] of Object.entries(j.persos)) {
        const t = (total[nom] ||= { nom, devant: 0, connecte: 0 });
        t.devant += c.devant || 0;
        t.connecte += c.connecte || 0;
      }
    }
    return Object.values(total);
  }

  function afficherTemps() {
    const zone = el("temps-jeu");
    zone.replaceChildren();
    const lignes = (vue === "jour" ? lignesDuJour(jourLocal()) : lignesSemaine())
      .sort((a, b) => b.devant - a.devant || b.connecte - a.connecte);
    const totalDevant = lignesDuJour(jourLocal()).reduce((s, l) => s + l.devant, 0);
    let resume = totalDevant ? duree(totalDevant) + " aujourd'hui" : "";
    if (donnees.session_min >= 1) resume += (resume ? " · " : "") + "session " + duree(donnees.session_min * 60);
    el("temps-resume").textContent = resume;

    if (vue === "semaine") zone.append(histogramme());
    if (!lignes.length) {
      zone.append(noeud("div", "vide", vue === "jour"
        ? "Rien pour l'instant aujourd'hui : connecte tes persos, le compteur tourne tout seul."
        : "Pas encore de temps de jeu sur les 7 derniers jours."));
      return;
    }
    const max = Math.max(...lignes.map((l) => l.connecte), 1);
    for (const l of lignes) {
      const ligne = noeud("div", "temps-ligne");
      const nom = noeud("span", "temps-nom", l.nom);
      nom.style.borderLeftColor = couleurPerso(l.nom);
      const barre = noeud("span", "temps-barre");
      const connecte = noeud("i", "temps-connecte");
      connecte.style.width = (100 * l.connecte / max).toFixed(1) + "%";
      const devant = noeud("i", "temps-devant");
      devant.style.width = (100 * Math.min(l.devant, l.connecte) / max).toFixed(1) + "%";
      devant.style.background = couleurPerso(l.nom);
      barre.append(connecte, devant);
      const chiffres = noeud("span", "temps-chiffres");
      chiffres.append(noeud("strong", "", duree(l.devant)), document.createTextNode(" joué · " + duree(l.connecte) + " connecté"));
      ligne.append(nom, barre, chiffres);
      zone.append(ligne);
    }
  }

  // 7 colonnes : temps joué (tous persos) chaque jour de la semaine.
  function histogramme() {
    const jours = [];
    for (let i = 6; i >= 0; i--) {
      const iso = jourLocal(-i);
      jours.push({ iso, total: lignesDuJour(iso).reduce((s, l) => s + l.devant, 0) });
    }
    const max = Math.max(...jours.map((j) => j.total), 1);
    const h = noeud("div", "temps-histo");
    for (const j of jours) {
      const col = noeud("div", "temps-col" + (j.iso === jourLocal() ? " aujourdhui" : ""));
      col.title = duree(j.total) + " de jeu";
      const b = noeud("i");
      b.style.height = Math.max(2, Math.round(46 * j.total / max)) + "px";
      const [y, m, d] = j.iso.split("-").map(Number);
      const etiquette = j.iso === jourLocal() ? "Auj." : new Date(y, m - 1, d).toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
      col.append(noeud("span", "temps-col-val", j.total ? duree(j.total) : ""), b, noeud("span", "temps-col-jour", etiquette));
      h.append(col);
    }
    return h;
  }

  // ---------- Gardien ----------
  function afficherGarde() {
    const zone = el("garde-liste");
    zone.replaceChildren();
    const l = donnees.alertes || [];
    el("garde-effacer").hidden = !l.length;
    for (const a of l.slice(0, 6)) {
      const texte = a.retour ? `${a.perso} est de retour`
        : a.raison === "fermee" ? `la fenêtre de ${a.perso} s'est fermée` : `${a.perso} s'est déconnecté`;
      const ligne = noeud("div", "garde-ligne " + (a.retour ? "retour" : "alerte"));
      ligne.append(noeud("span", "garde-ico", a.retour ? "✓" : "⚠"), noeud("span", "garde-heure", a.heure), noeud("span", "", texte));
      zone.append(ligne);
    }
  }

  // ---------- Anti-veille ----------
  function afficherVeille() {
    const e = el("anti-veille-etat");
    if (!cfg || !cfg.anti_veille) { e.textContent = ""; e.className = "veille-etat"; return; }
    e.textContent = donnees.anti_veille_actif ? "● PC gardé éveillé" : "en attente d'un Dofus";
    e.className = "veille-etat" + (donnees.anti_veille_actif ? " ok" : "");
  }

  function appliquerCases() {
    if (!cfg) return;
    el("garde-deco").checked = cfg.garde_deco !== false;
    el("anti-veille").checked = !!cfg.anti_veille;
    el("anti-veille-ecran").checked = !!cfg.anti_veille_ecran;
    el("anti-veille-ecran").disabled = !cfg.anti_veille;
    el("rappel-pause").value = String(cfg.rappel_pause_min || 0);
    if (el("notif-sujet") && document.activeElement !== el("notif-sujet")) el("notif-sujet").value = cfg.notif_sujet || "";
    if (el("notif-deco")) {
      el("notif-deco").checked = cfg.notif_deco !== false;
      el("notif-tour").checked = !!cfg.notif_tour;
      el("notif-absent").value = String(cfg.notif_absent_min || 2);
    }
    afficherVeille();
  }

  // ---------- Alertes sur le téléphone (ntfy) ----------
  const SUJET_OK = /^[A-Za-z0-9_-]{6,64}$/;
  async function reglerNotif(texte) {
    const sujet = el("notif-sujet").value.trim();
    if (sujet && !SUJET_OK.test(sujet)) { message("Sujet invalide : 6 à 64 lettres, chiffres, - ou _ (pas d'espace).", "erreur"); return; }
    const r = { sujet, deco: el("notif-deco").checked, tour: el("notif-tour").checked, absentMin: Number(el("notif-absent").value) || 2 };
    if (cfg) { cfg.notif_sujet = r.sujet; cfg.notif_deco = r.deco; cfg.notif_tour = r.tour; cfg.notif_absent_min = r.absentMin; }
    try {
      await invoke("reglage_notif", r);
      if (texte) message(texte);
    } catch (e) { message(e, "erreur"); }
  }
  function brancherNotif() {
    if (!el("notif-sujet")) return;
    el("notif-sujet").addEventListener("change", () => reglerNotif(el("notif-sujet").value.trim()
      ? "Sujet enregistré : abonne ton téléphone à « " + el("notif-sujet").value.trim() + " » dans l'appli ntfy." : "Alertes sur le téléphone coupées."));
    el("notif-generer").addEventListener("click", () => {
      const lettres = "abcdefghijkmnpqrstuvwxyz23456789";
      const a = new Uint32Array(12);
      crypto.getRandomValues(a);
      el("notif-sujet").value = "kompagnon-" + Array.from(a, (n) => lettres[n % lettres.length]).join("");
      reglerNotif("Sujet créé : abonne ton téléphone à « " + el("notif-sujet").value + " » dans ntfy, puis ▶ Tester.");
    });
    el("notif-tester").addEventListener("click", async () => {
      const sujet = el("notif-sujet").value.trim();
      if (!SUJET_OK.test(sujet)) { message("Crée ou tape d'abord un sujet (🎲 créer).", "erreur"); return; }
      try { await invoke("tester_notif", { sujet }); message("Message d'essai envoyé : regarde ton téléphone 📱"); }
      catch (e) { message(e, "erreur"); }
    });
    el("notif-deco").addEventListener("change", () => reglerNotif(el("notif-deco").checked ? "Les déconnexions iront aussi sur le téléphone." : "Plus de déconnexions sur le téléphone."));
    el("notif-tour").addEventListener("change", () => reglerNotif(el("notif-tour").checked ? "Les tours iront sur le téléphone quand tu es loin du PC." : "Plus de tours sur le téléphone."));
    el("notif-absent").addEventListener("change", () => reglerNotif(""));
  }

  async function regler(texte) {
    const r = {
      garde: el("garde-deco").checked,
      antiVeille: el("anti-veille").checked,
      ecran: el("anti-veille-ecran").checked,
      pauseMin: Number(el("rappel-pause").value) || 0,
    };
    if (cfg) { cfg.garde_deco = r.garde; cfg.anti_veille = r.antiVeille; cfg.anti_veille_ecran = r.ecran; cfg.rappel_pause_min = r.pauseMin; }
    el("anti-veille-ecran").disabled = !r.antiVeille;
    try {
      await invoke("reglage_surveillance", r);
      if (texte) message(texte(r));
    } catch (e) { message(e, "erreur"); }
    charger();
  }

  async function charger() {
    try { donnees = await invoke("temps_de_jeu"); } catch (_) { return; }
    afficherTemps();
    afficherGarde();
    afficherVeille();
  }
  window.__surveillance = { charger, duree };

  function premierPerso() {
    const p = ((cfg && cfg.persos) || []).find((q) => q.actif !== false && q.nom.trim());
    return p ? p.nom.trim() : "Kompagnon";
  }

  async function demarrer() {
    try { cfg = await invoke("lire_config"); } catch (_) { cfg = null; }
    appliquerCases();
    brancherNotif();
    el("garde-deco").addEventListener("change", () => regler((r) => r.garde
      ? "Gardien activé : une voix te prévient si un perso tombe." : "Gardien coupé."));
    el("anti-veille").addEventListener("change", () => regler((r) => r.antiVeille
      ? "Anti-veille activé : le PC reste éveillé tant qu'un Dofus est ouvert." : "Anti-veille coupé : Windows reprend ses réglages de veille."));
    el("anti-veille-ecran").addEventListener("change", () => regler((r) => r.ecran ? "L'écran restera allumé aussi." : "L'écran peut s'éteindre, le PC reste éveillé."));
    el("rappel-pause").addEventListener("change", () => regler((r) => r.pauseMin
      ? `Rappel de pause après ${duree(r.pauseMin * 60)} de jeu sans coupure.` : "Rappel de pause coupé."));
    el("essai-garde").addEventListener("click", () => direAnnonce(`Attention, ${premierPerso()} est déconnecté.`, true));
    el("garde-effacer").addEventListener("click", async () => {
      try { await invoke("effacer_alertes"); } catch (_) {}
      charger();
    });
    for (const b of document.querySelectorAll(".temps-vue")) {
      b.addEventListener("click", () => {
        vue = b.dataset.vue;
        for (const x of document.querySelectorAll(".temps-vue")) x.classList.toggle("actif", x === b);
        afficherTemps();
      });
    }
    try {
      await listen("garde-alerte", (e) => {
        const a = e.payload || {};
        if (cfg && cfg.garde_deco === false) return;
        direAnnonce(a.phrase || "", true);
        if (!a.retour) message("⚠ " + a.heure + " : " + (a.raison === "fermee" ? `la fenêtre de ${a.perso} s'est fermée.` : `${a.perso} s'est déconnecté.`), "erreur");
        else message(`✓ ${a.perso} est de retour.`);
        charger();
      });
      await listen("rappel-pause", (e) => {
        direAnnonce(String(e.payload || ""), true);
        message("☕ " + e.payload);
      });
      await listen("anti-veille", () => charger());
      await listen("config-maj", (e) => {
        if (!e.payload) return;
        cfg = e.payload;
        appliquerCases();
        afficherTemps();
      });
    } catch (_) {}
    charger();
    setInterval(charger, 30000);
  }
  demarrer();
})();
