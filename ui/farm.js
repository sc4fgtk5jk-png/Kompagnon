// Carnet de farm (feuille de route 0.59), onglet Outils : une session = une ressource (ou un
// monstre), un compteur que TU fais avancer, un chrono, et le rythme à l'heure. Prix unitaire
// facultatif → kamas à l'heure. Tout reste sur ton PC (localStorage « carnet-farm »).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-farm")) return;
  const CLE = "carnet-farm";
  const lire = () => { try { return Object.assign({ session: null, archives: [] }, JSON.parse(localStorage.getItem(CLE) || "{}")); } catch (_) { return { session: null, archives: [] }; } };
  const ecrire = (c) => { try { localStorage.setItem(CLE, JSON.stringify(c)); } catch (_) {} };
  const dire = (t, type) => { if (typeof message === "function") message(t, type); };

  // Calculs (exposés pour les tests).
  function duree(s, maintenant) {
    if (!s) return 0;
    return Math.max(0, (s.pause_ms != null ? s.pause_ms : (maintenant - s.debut)) );
  }
  function parHeure(qte, ms) { return ms > 0 ? Math.round(qte * 3600000 / ms) : 0; }
  function hms(ms) {
    const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return (h ? h + " h " : "") + String(m).padStart(h ? 2 : 1, "0") + " min " + String(s).padStart(2, "0") + " s";
  }
  const kamas = (n) => Math.round(n).toLocaleString("fr-FR") + " k";

  function afficher() {
    const c = lire();
    const s = c.session;
    $("farm-nouvelle").hidden = !!s;
    $("farm-session").hidden = !s;
    if (s) {
      const ms = duree(s, Date.now());
      $("farm-titre").textContent = "🌾 " + s.nom + (s.perso ? " · " + s.perso : "");
      $("farm-compte").textContent = s.qte;
      const h = parHeure(s.qte, ms);
      $("farm-rythme").textContent = hms(ms) + " · " + h + " / h" + (s.prix ? " · " + kamas(h * s.prix) + " / h" : "");
      $("farm-pause").textContent = s.pause_ms != null ? "▶ Reprendre" : "⏸ Pause";
    }
    const ul = $("farm-archives");
    ul.innerHTML = "";
    const meilleurs = {};
    for (const a of c.archives) meilleurs[a.nom] = Math.max(meilleurs[a.nom] || 0, parHeure(a.qte, a.ms));
    for (const a of c.archives.slice().reverse().slice(0, 15)) {
      const li = document.createElement("li");
      const h = parHeure(a.qte, a.ms);
      li.textContent = `${a.date} · ${a.nom}${a.perso ? " (" + a.perso + ")" : ""} : ${a.qte} en ${hms(a.ms)} → ${h} / h` + (a.prix ? ` · ${kamas(h * a.prix)} / h` : "") + (h === meilleurs[a.nom] && c.archives.filter((x) => x.nom === a.nom).length > 1 ? " 🏆" : "");
      ul.appendChild(li);
    }
    $("farm-vide").hidden = c.archives.length > 0;
  }

  function ajouter(n) {
    const c = lire();
    if (!c.session) return;
    c.session.qte = Math.max(0, c.session.qte + n);
    ecrire(c);
    afficher();
  }

  $("farm-demarrer").addEventListener("click", () => {
    const nom = $("farm-nom").value.trim();
    if (!nom) { dire("Dis ce que tu farmes (ressource ou monstre).", "erreur"); return; }
    const c = lire();
    c.session = { nom, perso: $("farm-perso").value.trim(), prix: Number($("farm-prix").value) || 0, qte: 0, debut: Date.now(), pause_ms: null };
    ecrire(c);
    afficher();
  });
  for (const b of document.querySelectorAll("[data-farm]")) b.addEventListener("click", () => ajouter(Number(b.dataset.farm)));
  $("farm-saisie").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const n = parseInt($("farm-saisie").value, 10);
    if (Number.isFinite(n)) ajouter(n);
    $("farm-saisie").value = "";
  });
  $("farm-pause").addEventListener("click", () => {
    const c = lire();
    const s = c.session;
    if (!s) return;
    if (s.pause_ms != null) { s.debut = Date.now() - s.pause_ms; s.pause_ms = null; }
    else s.pause_ms = Date.now() - s.debut;
    ecrire(c);
    afficher();
  });
  $("farm-finir").addEventListener("click", () => {
    const c = lire();
    const s = c.session;
    if (!s) return;
    const ms = duree(s, Date.now());
    if (s.qte > 0) c.archives.push({ nom: s.nom, perso: s.perso, prix: s.prix, qte: s.qte, ms, date: new Date().toLocaleDateString("fr-FR") });
    c.archives = c.archives.slice(-100);
    c.session = null;
    ecrire(c);
    afficher();
    if (s.qte > 0) dire(`🌾 Session gardée : ${s.qte} ${s.nom} → ${parHeure(s.qte, ms)} / h.`);
  });
  setInterval(() => { if (lire().session && !$("farm-session").hidden) afficher(); }, 1000);
  window.__farm = { afficher, parHeure, hms };
  afficher();
})();
