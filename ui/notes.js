// Pense-bête par perso (façon Sticky Notes) : une petite note sous chaque perso de la team,
// pour savoir où on en était (« finir la quête du Turquoise », « vendre les ressources »…).
// Gardé dans notes-persos.json, dans le dossier de Kompagnon.
(function () {
  if (!document.getElementById("team")) return;
  let notes = {};
  let enEdition = null;
  let brouillon = null; // texte en cours de frappe (la team peut se redessiner pendant ce temps)

  const cle = (nom) => nom.trim().toLowerCase();
  const note = (nom) => notes[cle(nom)] || null;

  function retracer() {
    if (typeof afficherTeam === "function") afficherTeam();
  }

  async function sauver() {
    try { await invoke("ecrire_donnees", { nom: "notes", valeur: notes }); }
    catch (e) { message(e, "erreur"); }
  }

  function maintenant() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")
      + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function quand(texte) {
    if (!texte) return "";
    const [jour, heure] = texte.split(" ");
    const [y, m, d] = jour.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const auj = new Date(); auj.setHours(0, 0, 0, 0);
    const ecart = Math.round((auj - date) / 86400000);
    if (ecart === 0) return "aujourd'hui " + heure;
    if (ecart === 1) return "hier " + heure;
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  }

  function ecrire(nom, texte) {
    const t = (texte || "").trim().slice(0, 240);
    const avant = note(nom);
    if (!t) delete notes[cle(nom)];
    else if (!avant || avant.texte !== t) notes[cle(nom)] = { perso: nom.trim(), texte: t, modifie: maintenant() };
    else return;
    sauver();
  }

  function editer(nom) {
    enEdition = nom;
    retracer();
    const champ = document.querySelector(".note-perso input");
    if (champ) { champ.focus(); champ.select(); }
  }

  // Bouton 📝 juste après le nom du perso.
  function brancher(ligne, nom) {
    const n = note(nom);
    const b = document.createElement("button");
    b.className = "icone note-bouton" + (n ? " pleine" : "");
    b.textContent = "📝";
    b.title = n ? "Pense-bête : " + n.texte : "Ajouter un pense-bête pour " + nom;
    b.setAttribute("aria-label", "Pense-bête de " + nom);
    b.addEventListener("click", () => editer(nom));
    const apres = ligne.querySelector(".nom-perso");
    if (apres) apres.after(b); else ligne.append(b);
  }

  // Ligne sous le perso : la note, ou le champ pour l'écrire.
  function ligneNote(nom) {
    const n = note(nom);
    if (enEdition && cle(enEdition) === cle(nom)) {
      const div = document.createElement("div");
      div.className = "note-perso edition";
      const champ = document.createElement("input");
      champ.type = "text";
      champ.maxLength = 240;
      let fini = false;
      champ.value = brouillon !== null ? brouillon : (n ? n.texte : "");
      champ.addEventListener("input", () => (brouillon = champ.value));
      // La team peut se redessiner pendant la frappe : le nouveau champ reprend la main.
      setTimeout(() => { if (champ.isConnected && !fini) champ.focus(); }, 0);
      champ.placeholder = "Où en est " + nom + " ? (ex. finir la quête du Turquoise, vendre les ressources…)";

      const terminer = (garder) => {
        if (fini) return;
        fini = true;
        if (garder) ecrire(nom, champ.value);
        enEdition = null;
        brouillon = null;
        retracer();
      };
      champ.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); terminer(true); }
        else if (e.key === "Escape") { e.preventDefault(); terminer(false); }
      });
      // Champ retiré par un nouveau dessin de la team : ce n'est pas un vrai départ.
      champ.addEventListener("blur", () => setTimeout(() => { if (champ.isConnected) terminer(true); }, 0));
      div.append(champ);
      return div;
    }
    if (!n) return null;
    const div = document.createElement("div");
    div.className = "note-perso";
    const texte = document.createElement("button");
    texte.className = "note-texte";
    texte.textContent = n.texte;
    texte.title = "Modifier le pense-bête (noté " + quand(n.modifie) + ")";
    texte.addEventListener("click", () => editer(nom));
    const date = document.createElement("span");
    date.className = "note-date";
    date.textContent = quand(n.modifie);
    const fait = document.createElement("button");
    fait.className = "icone note-fait";
    fait.textContent = "✓";
    fait.title = "C'est fait : effacer le pense-bête";
    fait.addEventListener("click", () => {
      ecrire(nom, "");
      message(`Pense-bête de ${nom} effacé. Bien joué !`);
      retracer();
    });
    div.append(texte, date, fait);
    return div;
  }

  window.__notes = { brancher, ligneNote, editer, toutes: () => notes };

  (async () => {
    try {
      const v = await invoke("lire_donnees", { nom: "notes" });
      notes = v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch (_) { notes = {}; }
    retracer();
  })();
})();
