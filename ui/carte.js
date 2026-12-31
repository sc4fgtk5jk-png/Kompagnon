// Mini-map de Kompagnon : la vraie carte du monde des Douze (les images de la carte du monde
// servies par DofusDB, gardées sur le PC après le 1er affichage), avec par-dessus :
// - ta position, lue toute seule dans le coin de l'écran de Dofus (rien n'est lu dans le jeu),
//   ou copiée (presse-papier), ou donnée à la main (📍) ;
// - l'objectif de la quête suivie dans le guide (🎯), relié à ta position ;
// - les zones d'un monstre, les cases déjà visitées.
// Sans internet ni tuiles, on retombe sur l'ancien dessin case par case.
//
// - On tape un monstre (ou une zone, un donjon, des coordonnées) : ses zones s'allument.
// - Clic sur une case : le /travel est copié (c'est le joueur qui le colle dans le jeu)
//   et la case est cochée « déjà visitée ». Clic droit : cocher / décocher.
// - Molette : zoom ; glisser : se déplacer. ↺ efface les marqueurs et les cases cochées.
//
// Utilisée par l'onglet Outils (index.html) et par la fenêtre flottante (carte.html).
// Les cases cochées et la dernière recherche sont dans localStorage, donc partagées
// entre les deux. Rien n'est lu dans le jeu, rien ne lui est envoyé.
(function () {
  const CLE_VISITEES = "carte-visitees";
  const CLE_SELECTION = "carte-selection";
  const CLE_TRAVEL = "carte-dernier-travel";
  const CLE_OBJECTIF = "carte-objectif";
  const CLE_SUIVRE = "carte-suivre";
  const CLE_TEAM = "carte-objectifs-team";
  const CLE_EQUIPE = "carte-objectifs-equipe";
  const CLE_MARQUES = "carte-marqueurs-equipe";  // marqueurs partagés par l'équipe (0.59)  // objectifs des membres de l'équipe par code (0.58)      // 🎯 des autres persos (écrit par le guide)
  const CLE_CHASSE = "carte-chasse";            // cartes candidates de l'indice de chasse (écrit par la chasse)
  const CLE_FAIT = "carte-objectif-fait";       // ✓ cliqué sur la carte (lu par le guide)
  const CLE_COULEURS_QUETES = "couleurs-quetes"; // couleurs choisies à la main, par quête
  const CLE_TOURNEE = "carte-tournee";          // tournée de la team affichée ou non
  const COULEURS_QUETES = ["#ff7a3c", "#e6b450", "#a3c95a", "#c38cf0", "#f08cc3", "#5fe0c8", "#ef5f6f", "#f0d25f"];
  const COULEUR_OBJECTIF = "#ff7a3c";
  // Carte du monde de DofusDB (/worlds id 1) : voir carte.rs. Une carte du jeu = 69,5 × 49,7 px.
  // Les autres mondes (Incarnam, dimensions, La Source…) ont leur propre géométrie (mondes.rs) :
  // la carte bascule toute seule sur le monde de ta position.
  const DOUZE = { id: 1, nom: "Monde des Douze", ox: 6480, oy: 4944, mw: 69.5, mh: 49.7, l: 10000, h: 9664, tuile: 250, echelles: [0.2, 0.4, 0.6, 0.8, 1] };
  let MONDE = DOUZE;
  let RAPPORT = MONDE.mh / MONDE.mw;
  let ECHELLES = MONDE.echelles;
  let listeMondes = null;
  const nomsMondes = { 1: "Monde des Douze", 2: "Incarnam" };
  function chargerMondes(invoke) {
    if (!listeMondes) {
      listeMondes = invoke("mondes_liste").then((r) => (r && r.mondes) || []).catch(() => []);
      listeMondes.then((l) => { for (const m of l) nomsMondes[m.id] = m.nom; });
    }
    return listeMondes;
  }
  // Change la géométrie de la carte (id 0 = carte locale : quadrillage simple, sans tuiles).
  function geometrie(m) {
    if (!m || m.id === 1) MONDE = DOUZE;
    else MONDE = { id: m.id, nom: m.nom, ox: m.ox, oy: m.oy, mw: m.mw || 69.5, mh: m.mh || 49.7, l: m.l, h: m.h, tuile: 250,
      echelles: (m.echelles || ["0.25", "0.5", "0.75", "1"]).map(Number), local: !m.l };
    RAPPORT = MONDE.mh / MONDE.mw;
    ECHELLES = MONDE.echelles;
  }
  const SOURCES = { ecran: "lue à l'écran", "presse-papier": "copiée", manuel: "donnée à la main" };
  const COULEURS = ["#e6b450", "#5fb3f0", "#e2714f", "#a3c95a", "#c38cf0", "#f08cc3", "#5fe0c8", "#f0d25f"];
  const ZOOM_MIN = 2.5, ZOOM_MAX = 100;
  const ICONES = { monstre: "🐗", donjon: "🏰", zone: "🗺", pnj: "🧑", dofus: "🥚", carte: "📍" };

  // Le fond est le même pour toutes les cartes de la page : chargé une seule fois.
  let fondPromesse = null;
  function chargerFond(invoke, forcer) {
    if (!fondPromesse || forcer) {
      fondPromesse = invoke("carte_fond", { forcer: !!forcer }).then(preparerFond);
      fondPromesse.catch(() => { fondPromesse = null; });
    }
    return fondPromesse;
  }

  function preparerFond(f) {
    const cases = new Map();
    const parRegion = new Map();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const zones = f.zones || {};
    for (const [x, y, sz] of f.cartes || []) {
      const z = zones[sz];
      const region = z ? z[1] : -1;
      cases.set(x + "," + y, { sz, region });
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (!parRegion.has(region)) parRegion.set(region, { sx: 0, sy: 0, n: 0 });
      const r = parRegion.get(region); r.sx += x; r.sy += y; r.n++;
    }
    const etiquettes = [];
    for (const [id, r] of parRegion) {
      const nom = (f.regions || {})[id];
      if (nom && r.n >= 6) etiquettes.push({ nom, x: r.sx / r.n, y: r.sy / r.n, n: r.n });
    }
    return { cases, zones, regions: f.regions || {}, etiquettes, bornes: cases.size ? { x0, x1, y0, y1 } : null };
  }

  // ---------- Tuiles (partagées par toutes les cartes de la page) ----------
  const tuiles = new Map();
  const fileTuiles = [];
  // 192 tuiles de 250 × 250 en RGBA ≈ 46 Mio, hors vue plus grande.
  const MAX_TUILES = 192;
  let vueTuiles = 0;
  function limiterTuiles() {
    if (tuiles.size <= MAX_TUILES) return;
    for (const [cle, t] of tuiles) {
      if (t.vue === vueTuiles || t.etat === "charge") continue;
      if (t.img) { t.img.close(); tuilesOk--; }
      tuiles.delete(cle);
      if (tuiles.size <= MAX_TUILES) break;
    }
  }
  let tuilesEnCours = 0, tuilesOk = 0;
  const abonnes = new Set();
  let prevenirPrevu = false, repriseTuiles;
  function viderTuiles() {
    clearTimeout(repriseTuiles);
    fileTuiles.length = 0;
    for (const t of tuiles.values()) t.img?.close();
    tuiles.clear();
    tuilesOk = 0;
    // Les décodages déjà lancés se terminent et libèrent leur propre emplacement.
  }
  function prevenir() {
    if (prevenirPrevu) return;
    prevenirPrevu = true;
    requestAnimationFrame(() => { prevenirPrevu = false; for (const f of abonnes) f(); });
  }
  function colonnesTuiles(e) { return Math.ceil(MONDE.l * e / MONDE.tuile); }
  function lignesTuiles(e) { return Math.ceil(MONDE.h * e / MONDE.tuile); }
  function lancerTuiles(invoke) {
    while (tuilesEnCours < 6 && fileTuiles.length) {
      const t = fileTuiles.pop();
      const cle = t.cle;
      if (tuiles.get(cle) !== t) continue;
      if (t.vue !== vueTuiles) { tuiles.delete(cle); continue; }
      t.etat = "charge";
      tuilesEnCours++;
      const [m, e, n] = cle.split("/");
      invoke("carte_tuile", { echelle: e, numero: +n, monde: +m })
        .then((octets) => createImageBitmap(new Blob([octets], { type: "image/jpeg" })))
        .then((img) => {
          if (tuiles.get(cle) !== t) { img.close(); return; }
          t.img = img; t.etat = "ok"; tuilesOk++;
        })
        .catch(() => {
          if (tuiles.get(cle) !== t) return;
          t.etat = "erreur"; t.reessai = Date.now() + 30000;
          // Regrouper les nouvelles tentatives même si la carte reste immobile.
          clearTimeout(repriseTuiles);
          repriseTuiles = setTimeout(prevenir, 30100);
        })
        .finally(() => { tuilesEnCours--; limiterTuiles(); lancerTuiles(invoke); prevenir(); });
    }
  }
  // Demande une tuile ; renvoie l'image si elle est déjà là.
  function tuile(invoke, e, n) {
    const cle = MONDE.id + "/" + (e === 1 ? "1" : String(e)) + "/" + n;
    let t = tuiles.get(cle);
    if (!t || (t.etat === "erreur" && Date.now() >= t.reessai)) {
      t = { cle, etat: "attente", img: null, vue: vueTuiles };
      tuiles.set(cle, t);
      fileTuiles.push(t);
      lancerTuiles(invoke);
    } else {
      t.vue = vueTuiles;
    }
    return t.img;
  }

  function couleurRegion(id) {
    const h = ((id * 47) % 360 + 360) % 360;
    return `hsl(${h}, 22%, 24%)`;
  }

  function lireJSON(cle, defaut) {
    try { const v = JSON.parse(localStorage.getItem(cle)); return v == null ? defaut : v; } catch (_) { return defaut; }
  }
  function ecrireJSON(cle, v) {
    try { if (v == null) localStorage.removeItem(cle); else localStorage.setItem(cle, JSON.stringify(v)); } catch (_) {}
  }

  // « #ff7a3c » → « rgba(255,122,60,a) ».
  function rgba(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    const v = parseInt(m ? m[1] : "ff7a3c", 16);
    return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`;
  }

  function el(tag, classe, texte) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texte != null) e.textContent = texte;
    return e;
  }

  function monter(racine, options = {}) {
    const tauri = window.__TAURI__;
    const invoke = tauri.core.invoke;

    racine.classList.add("km-carte");
    racine.innerHTML = `
      <div class="km-barre">
        <input type="text" class="km-texte" placeholder="Monstre, zone, donjon ou x,y…" spellcheck="false" autocomplete="off">
        <button class="km-btn km-ici" title="Je suis ici : clique ensuite sur ta case (si la lecture de l'écran ne marche pas)">📍</button>
        <button class="km-btn km-pos" title="État de la lecture de ta position (clic : réglages et calibrage)"><span class="km-pos-point"></span><span class="km-pos-texte">Position</span></button>
        <button class="km-btn km-reset" title="Effacer les marqueurs et décocher toutes les cases">↺</button>
        <select class="km-monde" title="Monde affiché. « Auto » : d'après le nom de zone lu dans le coin de l'écran. Un monde choisi ici passe toujours avant la lecture.">
          <option value="0">🌍 Auto</option>
        </select>
      </div>
      <div class="km-suivi" hidden></div>
      <div class="km-resultats" hidden></div>
      <div class="km-zones"></div>
      <div class="km-vue">
        <canvas></canvas>
        <div class="km-bulle" hidden></div>
        <div class="km-etat" hidden></div>
        <div class="km-commandes">
          <button class="km-btn km-plus" title="Zoomer">+</button>
          <button class="km-btn km-moins" title="Dézoomer">−</button>
          <button class="km-btn km-cadrer" title="Recadrer sur les marqueurs">⌖</button>
          <button class="km-btn km-suivre" title="Suivre ma position">◎</button>
          <button class="km-btn km-calque" title="Vraie carte / carte schématique">▦</button>
          <button class="km-btn km-couches-btn" title="Couches : zaaps, donjons, temples, ateliers, hôtels de vente, banques, passages">◈</button>
        </div>
        <div class="km-ou" hidden></div>
        <div class="km-corriger" hidden>
          <span>Ce n'est pas le bon monde ?</span>
          <select class="km-corriger-monde" title="Choisis le bon monde : Kompagnon s'en souviendra pour cette zone"><option value="">Corriger…</option></select>
        </div>
        <div class="km-couches" hidden>
          <label><input type="checkbox" data-couche="zaap"> 🌀 Zaaps</label>
          <label><input type="checkbox" data-couche="zaapi"> ◦ Zaapis</label>
          <label><input type="checkbox" data-couche="donjon"> 🏰 Donjons</label>
          <label><input type="checkbox" data-couche="passage"> 🚪 Passages et accès cachés</label>
          <label><input type="checkbox" data-couche="temple"> ⛩ Temples de classe</label>
          <label><input type="checkbox" data-couche="atelier"> 🔨 Ateliers</label>
          <label><input type="checkbox" data-couche="hdv"> ⚖ Hôtels de vente</label>
          <label><input type="checkbox" data-couche="service"> 🏦 Banques, milices, enclos…</label>
        </div>
        <div class="km-calibration" hidden>
          <span class="km-calibration-texte">Nouvel écran : vérifions la lecture de ta position.</span>
          <button class="km-btn km-calibrer-vite">Calibrer</button>
          <button class="km-btn km-calibration-non" title="Plus tard">✕</button>
        </div>
      </div>
      <div class="km-pied">
        <span>Clic : /travel copié + case cochée · Clic droit : cocher/décocher · Molette : zoom</span>
        <details class="km-reglages">
          <summary title="Position automatique">⚙ Position</summary>
          <label><input type="checkbox" class="km-auto"> Lire ma position dans le coin de l'écran de Dofus</label>
          <p>Kompagnon regarde seulement les coordonnées affichées en haut à gauche du jeu (reconnaissance de texte de Windows). Rien n'est lu dans le jeu, rien ne lui est envoyé. Sinon : copie des coordonnées, ou 📍.</p>
          <button class="km-btn km-test">Tester maintenant</button>
          <button class="km-btn km-calibrer" title="Essaie plusieurs tailles de zone sur ta fenêtre Dofus et garde la meilleure">🎯 Calibrer</button>
          <div class="km-test-res"></div>
          <details class="km-corrections">
            <summary>Mes corrections de monde</summary>
            <div class="km-corrections-liste"></div>
          </details>
          <details class="km-journal">
            <summary>Journal des 50 dernières lectures</summary>
            <div class="km-journal-liste"></div>
            <button class="km-btn km-journal-copier" title="Copie le journal (sans nom de perso) pour le partager">Copier le journal</button>
          </details>
        </details>
      </div>
      <div class="km-donjon" hidden><span class="km-donjon-nom"></span><button class="km-btn km-donjon-ouvrir">Ouvrir la fiche</button><button class="km-btn km-donjon-fermer" title="Masquer">✕</button></div>
      <div class="km-toast" hidden></div>`;
    const q = (s) => racine.querySelector(s);
    const texte = q(".km-texte"), liste = q(".km-resultats"), puces = q(".km-zones");
    const vue = q(".km-vue"), canvas = q("canvas"), bulle = q(".km-bulle"), etat = q(".km-etat"), toast = q(".km-toast");
    const suiviQuete = q(".km-suivi"), ou = q(".km-ou");
    const ctx = canvas.getContext("2d");

    let fond = null;
    let camera = { cx: 0, cy: -10, s: 5 };
    let selection = lireJSON(CLE_SELECTION, null);
    let chasse = lireJSON(CLE_CHASSE, null);
    // Marqueurs de l'équipe encore frais (2 h).
    const lireMarques = () => (lireJSON(CLE_MARQUES, []) || []).filter((m) => Date.now() / 1000 - (m.temps || 0) < 7200);
    let marques = lireMarques();
    let visitees = new Set(lireJSON(CLE_VISITEES, []));
    let dernierTravel = lireJSON(CLE_TRAVEL, null);
    let survol = null;
    let resultats = [], choix = 0, numero = 0;
    let modeTuiles = true;
    let joueur = null, objectif = lireJSON(CLE_OBJECTIF, null), placer = false;
    // 🚩 de tes autres persos (guide) + ceux des membres de l'équipe par code.
    const lireTeam = () => (lireJSON(CLE_TEAM, []) || []).concat(lireJSON(CLE_EQUIPE, []) || []);
    let team = lireTeam();
    const lirePlan = () => {
      const plan = lireJSON("carte-plan-v1", null);
      return Array.isArray(plan?.pins) ? plan : null;
    };
    let plan = lirePlan(), planOuvert = false;
    let tournee = !!lireJSON(CLE_TOURNEE, false);
    let suivre = lireJSON(CLE_SUIVRE, true);
    let arriveSignale = "";
    abonnes.add(() => { if (racine.isConnected) dessiner(); });

    // ---------- Messages ----------
    function annoncer(t, type = "ok") {
      toast.textContent = t;
      toast.className = "km-toast " + type;
      toast.hidden = false;
      clearTimeout(annoncer.t);
      annoncer.t = setTimeout(() => { toast.hidden = true; }, 3200);
    }
    function montrerEtat(t, avecBouton) {
      etat.hidden = !t;
      etat.textContent = t || "";
      if (avecBouton) {
        const b = el("button", "km-btn", "Réessayer");
        b.addEventListener("click", () => demarrerFond(true));
        etat.append(" ", b);
      }
    }

    // ---------- Géométrie ----------
    function taille() { return { w: canvas.clientWidth, h: canvas.clientHeight }; }
    // Une case fait s pixels de large et s × RAPPORT de haut, comme sur la carte du jeu.
    function versEcran(x, y) {
      const { w, h } = taille();
      return [w / 2 + (x - camera.cx) * camera.s, h / 2 + (y - camera.cy) * camera.s * RAPPORT];
    }
    function versMonde(px, py) {
      const { w, h } = taille();
      return [Math.round((px - w / 2) / camera.s + camera.cx), Math.round((py - h / 2) / (camera.s * RAPPORT) + camera.cy)];
    }
    function cadrerSur(points, marge = 3) {
      if (!points.length) return;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const { w, h } = taille();
      camera.cx = (x0 + x1) / 2;
      camera.cy = (y0 + y1) / 2;
      const s = Math.min((w || 300) / (x1 - x0 + 1 + marge * 2), (h || 240) / ((y1 - y0 + 1 + marge * 2) * RAPPORT));
      camera.s = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, s));
      dessiner();
    }
    function pointsSelection() {
      const pts = [];
      if (objectif?.monde === MONDE.id) pts.push([objectif.x, objectif.y]);
      if (objectif?.monde === MONDE.id && departTournee()) pts.push([joueur.x, joueur.y]);
      for (const p of plan?.pins || []) if (p.monde === MONDE.id) pts.push([p.x, p.y]);
      if (!selection) return pts.concat(team.filter(t=>t.monde===MONDE.id).map((t) => [t.x, t.y]));
      for (const z of selection.zones || []) pts.push(...z.cartes);
      for (const p of selection.points || []) pts.push([p.x, p.y]);
      return pts;
    }
    function cadrer() {
      const pts = pointsSelection();
      if (pts.length) return cadrerSur(pts);
      if (fond && fond.bornes) {
        const b = fond.bornes;
        return cadrerSur([[b.x0, b.y0], [b.x1, b.y1]], 1);
      }
      dessiner();
    }

    // ---------- Dessin ----------
    function zonesDeCase(cle) {
      const r = [];
      for (const z of (selection && selection.zones) || []) if (z.cles.has(cle)) r.push(z);
      return r;
    }
    // Une carte par document. Garder la caméra et les données de suivi en mémoire.
    let fenetreVisible = true, enRepos = false, delaiRepos;
    function horsEcran() {
      return !fenetreVisible || document.hidden || !canvas.clientWidth || !canvas.clientHeight;
    }
    function actualiserVue() {
      if (!horsEcran()) {
        clearTimeout(delaiRepos);
        delaiRepos = undefined;
        enRepos = false;
        dessiner();
      } else if (!enRepos && delaiRepos === undefined) {
        delaiRepos = setTimeout(() => {
          delaiRepos = undefined;
          if (!horsEcran()) return;
          enRepos = true;
          viderTuiles();
          canvas.width = canvas.height = 0;
        }, 30000);
      }
    }
    let duoPin=null;
    function dessiner() {
      if (enRepos || !fenetreVisible || document.hidden) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0f0c09";
      ctx.fillRect(0, 0, w, h);
      const s = camera.s, sy = s * RAPPORT;
      const [mx0, my0] = versMonde(0, 0), [mx1, my1] = versMonde(w, h);
      const visible = (x, y) => x >= mx0 - 1 && x <= mx1 + 1 && y >= my0 - 1 && y <= my1 + 1;
      const avecTuiles = modeTuiles && dessinerTuiles(w, h, dpr);
      // Ailleurs que dans le Monde des Douze : ni fond schématique, ni zones, ni quêtes
      // (leurs coordonnées sont celles du Monde des Douze).
      const ailleurs = MONDE.id !== 1;
      const espace = !avecTuiles && s >= 7 ? 1 : 0;
      const caseRect = (px, py, marge = 0) => ctx.fillRect(px - s / 2 + marge, py - sy / 2 + marge, s - espace - marge * 2, sy - espace - marge * 2);
      if (avecTuiles && s >= 18) {
        // Quadrillage discret quand on voit les cartes une par une.
        ctx.strokeStyle = "rgba(0,0,0,0.22)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = mx0 - 1; x <= mx1 + 1; x++) { const [px] = versEcran(x, 0); ctx.moveTo(Math.round(px - s / 2) + 0.5, 0); ctx.lineTo(Math.round(px - s / 2) + 0.5, h); }
        for (let y = my0 - 1; y <= my1 + 1; y++) { const [, py] = versEcran(0, y); ctx.moveTo(0, Math.round(py - sy / 2) + 0.5); ctx.lineTo(w, Math.round(py - sy / 2) + 0.5); }
        ctx.stroke();
      }
      // Fond : une case par carte, teintée selon la région (si les tuiles ne sont pas là).
      if (fond && !avecTuiles && !ailleurs) {
        for (const [cle, c] of fond.cases) {
          const i = cle.indexOf(",");
          const x = +cle.slice(0, i), y = +cle.slice(i + 1);
          if (!visible(x, y)) continue;
          const [px, py] = versEcran(x, y);
          ctx.fillStyle = couleurRegion(c.region);
          caseRect(px, py);
        }
      } else if (!avecTuiles) {
        // Pas encore de fond : un quadrillage pour se repérer quand même.
        ctx.strokeStyle = "rgba(230,180,80,0.08)";
        ctx.lineWidth = 1;
        const pas = s < 6 ? 10 : 5;
        for (let x = Math.floor(mx0 / pas) * pas; x <= mx1; x += pas) { const [px] = versEcran(x, 0); ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke(); }
        for (let y = Math.floor(my0 / pas) * pas; y <= my1; y += pas) { const [, py] = versEcran(0, y); ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke(); }
      }
      if (!ailleurs) {
      // Zones choisies : cases colorées, cases déjà visitées cochées.
      for (const z of (selection && selection.zones) || []) {
        for (const [x, y] of z.cartes) {
          if (!visible(x, y)) continue;
          const [px, py] = versEcran(x, y);
          const vue_ = visitees.has(x + "," + y);
          ctx.globalAlpha = vue_ ? 0.22 : avecTuiles ? 0.5 : 0.85;
          ctx.fillStyle = z.couleur;
          caseRect(px, py);
          ctx.globalAlpha = 1;
          if (avecTuiles && s >= 8 && !vue_) {
            ctx.lineWidth = 1.5; ctx.strokeStyle = z.couleur;
            ctx.strokeRect(px - s / 2 + 1, py - sy / 2 + 1, s - 2, sy - 2);
          }
        }
      }
      // Coches (aussi sur les cases hors zone, cochées à la main).
      if (s >= 5) {
        ctx.strokeStyle = "#f6f0dc";
        ctx.lineWidth = Math.max(1, s / 8);
        for (const cle of visitees) {
          const i = cle.indexOf(",");
          const x = +cle.slice(0, i), y = +cle.slice(i + 1);
          if (!visible(x, y)) continue;
          const [px, py] = versEcran(x, y);
          const k = Math.min(s, 40);
          if (avecTuiles) { ctx.fillStyle = "rgba(10,8,6,0.35)"; caseRect(px, py); }
          ctx.beginPath();
          ctx.moveTo(px - k * 0.2, py);
          ctx.lineTo(px - k * 0.04, py + k * 0.16);
          ctx.lineTo(px + k * 0.22, py - k * 0.18);
          ctx.stroke();
        }
      }
      // Noms des régions quand on voit large.
      if (fond && s >= 3 && s < (avecTuiles ? 9 : 16)) {
        ctx.font = `600 ${s < 6 ? 10 : 11}px "Segoe UI", system-ui, sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        for (const e of fond.etiquettes) {
          if (s < 5 && e.n < 60) continue;
          if (!visible(Math.round(e.x), Math.round(e.y))) continue;
          const [px, py] = versEcran(e.x, e.y);
          ctx.fillStyle = "rgba(0,0,0,0.55)";
          ctx.fillText(e.nom, px + 1, py + 1);
          ctx.fillStyle = "rgba(239,227,198,0.82)";
          ctx.fillText(e.nom, px, py);
        }
      }
      } // fin du Monde des Douze seulement (zones, coches)
      // Couches (0.56.6) : zaaps, zaapis, donjons (repères de DofusDB), portails notés. Dans tous
      // les mondes (zaaps d'Incarnam…) depuis la 0.57.0.
      dessinerCouches(s, visible);
      // Marqueurs : centre de chaque zone, et points (donjon, coordonnées…).
      const epingle = (x, y, couleur) => {
        const [px, py] = versEcran(x, y);
        const r = Math.max(4, Math.min(8, s * 0.45));
        ctx.beginPath();
        ctx.arc(px, py - r, r, 0, Math.PI * 2);
        ctx.fillStyle = couleur; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = "#120e0a"; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - r * 0.5, py - r * 0.6); ctx.lineTo(px + r * 0.5, py - r * 0.6); ctx.closePath();
        ctx.fill();
      };
      if (!ailleurs) for (const z of (selection && selection.zones) || []) if (z.centre) epingle(z.centre[0], z.centre[1], z.couleur);
      if (!ailleurs) for (const p of (selection && selection.points) || []) epingle(p.x, p.y, "#e6b450");
      // Dernier /travel copié (ici ou dans la recherche rapide) : losange doré.
      if (dernierTravel && !ailleurs) {
        const [px, py] = versEcran(dernierTravel.x, dernierTravel.y);
        const r = Math.max(4, Math.min(7, s * 0.4));
        ctx.beginPath(); ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py); ctx.closePath();
        ctx.lineWidth = 2; ctx.strokeStyle = "#f6d88a"; ctx.stroke();
      }
      // Drapeau de quête (couleur de la quête), petit pour les autres persos de la team.
      const drapeau = (x, y, couleur, r, lettre) => {
        const [fx, fy] = versEcran(x, y);
        ctx.lineWidth = 2; ctx.strokeStyle = "#1a0f08";
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - r * 2.4); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(fx, fy - r * 2.4); ctx.lineTo(fx + r * 1.5, fy - r * 1.9); ctx.lineTo(fx, fy - r * 1.4); ctx.closePath();
        ctx.fillStyle = couleur; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(fx, fy, 3, 0, Math.PI * 2); ctx.fillStyle = couleur; ctx.fill();
        if (lettre && s >= 6) {
          ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = "left"; ctx.textBaseline = "middle";
          ctx.fillStyle = "rgba(0,0,0,0.75)"; ctx.fillText(lettre, fx + r * 1.7 + 1, fy - r * 1.9 + 1);
          ctx.fillStyle = couleur; ctx.fillText(lettre, fx + r * 1.7, fy - r * 1.9);
        }
      };
      for (const t of team) {
        if (t.monde !== MONDE.id) continue;
        if (objectif && t.monde === objectif.monde && t.x === objectif.x && t.y === objectif.y && t.quete_id === objectif.quete_id) continue;
        drapeau(t.x, t.y, t.couleur || COULEURS_QUETES[1], Math.max(4, Math.min(8, s * 0.26)), t.perso);
      }
      // Marqueurs partagés par l'équipe : losange turquoise avec le nom de qui l'a posé.
      if (MONDE.id === 1) for (const m of marques) {
        const [mx, my] = versEcran(m.x, m.y);
        const r = Math.max(5, Math.min(9, s * 0.3));
        ctx.save();
        ctx.beginPath(); ctx.moveTo(mx, my - r); ctx.lineTo(mx + r, my); ctx.lineTo(mx, my + r); ctx.lineTo(mx - r, my); ctx.closePath();
        ctx.fillStyle = "rgba(95,224,200,0.85)"; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(0,0,0,0.7)"; ctx.stroke();
        ctx.restore();
      }
      if(duoPin && duoPin.monde===MONDE.id && visible(duoPin.x,duoPin.y)){
        const [px,py]=versEcran(duoPin.x,duoPin.y);
        ctx.save();
        ctx.beginPath();ctx.arc(px,py,11,0,Math.PI*2);
        ctx.strokeStyle="#29103d";ctx.lineWidth=6;ctx.stroke();
        ctx.strokeStyle="#ffc578";ctx.lineWidth=3;ctx.stroke();
        ctx.font="bold 12px Segoe UI";ctx.textAlign="center";
        ctx.fillStyle="#21162e";ctx.fillRect(px-38,py-36,76,19);
        ctx.fillStyle="#ffd297";ctx.fillText("["+duoPin.x+", "+duoPin.y+"]",px,py-22);
        ctx.restore();
      }
      // Chasse au trésor (0.57) : départ de l'indice et cartes candidates surlignées.
      if (chasse && MONDE.id === 1) {
        const [ax, ay] = versEcran(0, 0), [bx, by] = versEcran(1, 1);
        const cw = Math.abs(bx - ax), ch = Math.abs(by - ay);
        (chasse.candidats || []).forEach((c, i) => {
          const [cx, cy] = versEcran(c[0], c[1]);
          ctx.save();
          if (i === 0) { ctx.fillStyle = "rgba(230,180,80,0.38)"; ctx.fillRect(cx - cw / 2, cy - ch / 2, cw, ch); }
          else ctx.setLineDash([4, 3]);
          ctx.lineWidth = i === 0 ? 2.5 : 1.5;
          ctx.strokeStyle = i === 0 ? "#e6b450" : "rgba(230,180,80,0.8)";
          ctx.strokeRect(cx - cw / 2, cy - ch / 2, cw, ch);
          ctx.restore();
        });
        if (chasse.depart) {
          const [dx, dy] = versEcran(chasse.depart[0], chasse.depart[1]);
          ctx.beginPath(); ctx.arc(dx, dy, Math.max(4, Math.min(8, cw * 0.25)), 0, Math.PI * 2);
          ctx.fillStyle = "#5fe0c8"; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.stroke();
        }
      }
      // Objectif de la quête suivie dans le guide : drapeau dans SON monde (0.57), relié à ta position.
      if (objectif && objectif.monde === MONDE.id) {
        const coul = objectif.couleur || COULEUR_OBJECTIF;
        const [ox, oy] = versEcran(objectif.x, objectif.y);
        if (joueur && (joueur.x !== objectif.x || joueur.y !== objectif.y)) {
          const [jx, jy] = versEcran(joueur.x, joueur.y);
          ctx.save();
          ctx.lineCap = "round";
          ctx.lineWidth = 5; ctx.strokeStyle = "rgba(20,10,5,0.55)";
          ctx.beginPath(); ctx.moveTo(jx, jy); ctx.lineTo(ox, oy); ctx.stroke();
          ctx.setLineDash([7, 6]);
          ctx.lineWidth = 2.5; ctx.strokeStyle = coul;
          ctx.beginPath(); ctx.moveTo(jx, jy); ctx.lineTo(ox, oy); ctx.stroke();
          ctx.restore();
        }
        const r = Math.max(6, Math.min(11, s * 0.35));
        ctx.beginPath(); ctx.arc(ox, oy, r * 1.6, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(coul, 0.55); ctx.lineWidth = 2; ctx.stroke();
        drapeau(objectif.x, objectif.y, coul, r, "");
      }
      // Tournée de la team : trait doré dans l'ordre conseillé, numéro sur chaque arrêt.
      if (tournee) {
        const ordre = ordreTournee();
        if (ordre.length >= 2) {
          const pts = (departTournee() ? [joueur] : []).concat(ordre).map((a) => versEcran(a.x, a.y));
          ctx.save();
          ctx.lineCap = "round"; ctx.lineJoin = "round";
          ctx.lineWidth = 4; ctx.strokeStyle = "rgba(20,10,5,0.5)";
          ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
          ctx.setLineDash([3, 5]); ctx.lineWidth = 2; ctx.strokeStyle = "#f6d88a";
          ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
          ctx.restore();
          ordre.forEach((a, i) => {
            const [x, y] = versEcran(a.x, a.y);
            ctx.beginPath(); ctx.arc(x - 9, y + 2, 7, 0, Math.PI * 2);
            ctx.fillStyle = "#1a0f08"; ctx.fill();
            ctx.lineWidth = 1.5; ctx.strokeStyle = a.couleur || COULEUR_OBJECTIF; ctx.stroke();
            ctx.font = '700 9px "Segoe UI", system-ui, sans-serif';
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillStyle = "#f6d88a"; ctx.fillText(String(i + 1), x - 9, y + 2.5);
          });
        }
      }
      plan?.pins.forEach((p, i) => {
        if (p.monde !== MONDE.id) return;
        const [x,y] = versEcran(p.x,p.y);
        ctx.save();
        ctx.fillStyle = "#ffb56b";
        ctx.strokeStyle = "#2a152a";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x+10,y-10,9,0,Math.PI*2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#241122"; ctx.font = "bold 11px Segoe UI";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(i+1),x+10,y-10);
        ctx.restore();
      });
      // Toi : point bleu entouré, comme sur la carte du jeu. Gris si la position est incertaine.
      if (departTournee()) {
        const incertain = joueur.fiable === false;
        const [jx, jy] = versEcran(joueur.x, joueur.y);
        const r = Math.max(5, Math.min(10, s * 0.3));
        ctx.beginPath(); ctx.arc(jx, jy, r * 1.7, 0, Math.PI * 2);
        if (!incertain) { ctx.strokeStyle = "rgba(90,190,255,0.5)"; ctx.lineWidth = 2; ctx.stroke(); }
        ctx.beginPath(); ctx.arc(jx, jy, r, 0, Math.PI * 2);
        ctx.fillStyle = incertain ? "#8a8a8a" : joueur.source === "ecran" ? "#3aa8ff" : "#7fb4d8"; ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = incertain ? "#cfcfcf" : "#ffffff"; ctx.stroke();
        const etiquette = incertain ? "Position incertaine" : joueur.perso;
        if ((s >= 10 || incertain) && etiquette) {
          ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = "center"; ctx.textBaseline = "bottom";
          ctx.fillStyle = "rgba(0,0,0,0.7)"; ctx.fillText(etiquette, jx + 1, jy - r - 3);
          ctx.fillStyle = incertain ? "#d8d8d8" : "#e8f5ff"; ctx.fillText(etiquette, jx, jy - r - 4);
        }
      }
      // Case survolée.
      if (survol) {
        const [px, py] = versEcran(survol[0], survol[1]);
        ctx.lineWidth = 1.5; ctx.strokeStyle = placer ? "#3aa8ff" : "#f6d88a";
        ctx.strokeRect(px - s / 2 - 0.5, py - sy / 2 - 0.5, s + 1 - espace, sy + 1 - espace);
      }
    }

    // Les tuiles de la vraie carte : d'abord la carte entière en petit (64 images), puis la
    // bonne finesse par-dessus. Renvoie false tant qu'aucune tuile n'a pu être affichée.
    function dessinerTuiles(w, h, dpr) {
      const s = camera.s;
      const pxParMonde = s / MONDE.mw; // pixels d'écran par pixel de la carte à l'échelle 1
      const voulue = ECHELLES.find((e) => e >= pxParMonde * dpr * 0.9) || 1;
      // Bord de l'écran en pixels de la carte (échelle 1).
      const mondeX = (px) => MONDE.ox + ((px - w / 2) / s + camera.cx + 0.5) * MONDE.mw;
      const mondeY = (py) => MONDE.oy + ((py - h / 2) / (s * RAPPORT) + camera.cy + 0.5) * MONDE.mh;
      const ecranX = (X) => w / 2 + ((X - MONDE.ox) / MONDE.mw - 0.5 - camera.cx) * s;
      const ecranY = (Y) => h / 2 + ((Y - MONDE.oy) / MONDE.mh - 0.5 - camera.cy) * s * RAPPORT;
      const X0 = mondeX(0), X1 = mondeX(w), Y0 = mondeY(0), Y1 = mondeY(h);
      let dessine = false;
      if (MONDE.local) return false;
      vueTuiles++;
      const petite = ECHELLES[0];
      for (const e of voulue === petite ? [petite] : [petite, voulue]) {
        const cols = colonnesTuiles(e), lignes = lignesTuiles(e), cote = MONDE.tuile / e;
        const c0 = Math.max(0, Math.floor(X0 / cote)), c1 = Math.min(cols - 1, Math.floor(X1 / cote));
        const l0 = Math.max(0, Math.floor(Y0 / cote)), l1 = Math.min(lignes - 1, Math.floor(Y1 / cote));
        for (let l = l0; l <= l1; l++) for (let c = c0; c <= c1; c++) {
          const img = tuile(invoke, e, l * cols + c + 1);
          if (!img) continue;
          const x = ecranX(c * cote), y = ecranY(l * cote);
          // +0.6 px : pas de fines lignes entre deux tuiles.
          ctx.drawImage(img, x, y, ecranX((c + 1) * cote) - x + 0.6, ecranY((l + 1) * cote) - y + 0.6);
          dessine = true;
        }
      }
      limiterTuiles();
      return dessine || (MONDE.id === 1 && tuilesOk > 0);
    }

    // ---------- Puces des zones ----------
    function afficherPuces() {
      puces.innerHTML = "";
      if (!selection) { puces.hidden = true; return; }
      puces.hidden = false;
      const titre = el("div", "km-titre");
      titre.append(el("b", "", selection.titre || ""));
      if (selection.detail) titre.append(el("span", "", " · " + selection.detail));
      puces.append(titre);
      for (const z of selection.zones || []) {
        const b = el("button", "km-puce" + (z.exterieur === false ? " interieur" : ""));
        const point = el("i"); point.style.background = z.couleur;
        const faites = z.cartes.filter(([x, y]) => visitees.has(x + "," + y)).length;
        b.append(point, el("span", "", z.nom), el("small", "", z.cartes.length ? ` ${faites}/${z.cartes.length}` : " ?"));
        b.title = (z.exterieur === false ? "Zone intérieure (donjon, grotte…) : position approximative.\n" : "") +
          (z.centre ? `Clic : recadrer et copier /travel ${z.centre[0]},${z.centre[1]}` : "Pas de carte connue pour cette zone");
        if (faites && faites === z.cartes.length) b.classList.add("finie");
        b.addEventListener("click", () => {
          if (z.cartes.length) cadrerSur(z.cartes);
          if (z.centre) copierTravel(z.centre[0], z.centre[1], z.nom, false);
        });
        puces.append(b);
      }
    }

    // ---------- Actions ----------
    async function copierTravel(x, y, nom, cocher) {
      const commande = "/travel " + x + "," + y;
      try {
        await invoke("copier", { texte: commande });
        dernierTravel = { x, y, nom: nom || "" };
        ecrireJSON(CLE_TRAVEL, dernierTravel);
        if (cocher) visitees.add(x + "," + y), sauverVisitees();
        annoncer("Copié : " + commande + " — colle-le dans le chat du jeu.");
      } catch (e) { annoncer(String(e), "erreur"); }
      dessiner();
      afficherPuces();
    }
    function sauverVisitees() { ecrireJSON(CLE_VISITEES, Array.from(visitees)); }
    function basculerVisite(x, y) {
      const cle = x + "," + y;
      if (visitees.has(cle)) visitees.delete(cle); else visitees.add(cle);
      sauverVisitees();
      dessiner();
      afficherPuces();
    }
    function remettreAZero() {
      selection = null; visitees = new Set(); dernierTravel = null;
      ecrireJSON(CLE_SELECTION, null); ecrireJSON(CLE_VISITEES, null); ecrireJSON(CLE_TRAVEL, null);
      texte.value = "";
      fermerListe();
      afficherPuces();
      cadrer();
      annoncer("Carte remise à zéro : marqueurs effacés, cases décochées.");
    }

    // La sélection est gardée sans les ensembles (pas sérialisables) : on les recalcule.
    function preparerSelection(sel) {
      if (!sel) return null;
      for (const z of sel.zones || []) z.cles = new Set(z.cartes.map(([x, y]) => x + "," + y));
      return sel;
    }
    function choisirSelection(sel) {
      ecrireJSON(CLE_SELECTION, { ...sel, zones: (sel.zones || []).map(({ cles, ...z }) => z) });
      selection = preparerSelection(sel);
      afficherPuces();
      cadrer();
    }

    // ---------- Recherche ----------
    function fermerListe() { liste.hidden = true; liste.innerHTML = ""; resultats = []; }
    function afficherListe(enCours, erreur) {
      liste.innerHTML = "";
      resultats.forEach((r, i) => {
        const b = el("button", "km-res" + (i === choix ? " choisi" : ""));
        b.append(el("span", "km-ico", ICONES[r.genre] || "•"), el("span", "km-nom", r.nom), el("span", "km-detail", r.detail || ""));
        b.addEventListener("mousedown", (e) => { e.preventDefault(); valider(r); });
        liste.append(b);
      });
      if (enCours) liste.append(el("div", "km-info", "Recherche dans DofusDB…"));
      else if (erreur) liste.append(el("div", "km-info erreur", erreur));
      else if (!resultats.length && texte.value.trim().length >= 3) liste.append(el("div", "km-info", "Rien trouvé."));
      liste.hidden = !liste.childNodes.length;
    }
    let minuterie = null;
    function chercher() {
      clearTimeout(minuterie);
      const t = texte.value;
      const n = ++numero;
      choix = 0;
      if (!t.trim()) { fermerListe(); return; }
      minuterie = setTimeout(async () => {
        let locaux = [];
        try { locaux = await invoke("recherche_locale", { texte: t }); } catch (_) {}
        if (n !== numero) return;
        resultats = locaux;
        const distant = t.trim().length >= 3 && !(locaux[0] && locaux[0].genre === "carte");
        afficherListe(distant);
        if (!distant) return;
        let distants = [], erreur = "";
        try { distants = await invoke("recherche_dofusdb", { texte: t }); } catch (e) { erreur = String(e); }
        if (n !== numero) return;
        // Pour la carte, les monstres d'abord (c'est le but), puis zones, donjons…
        const ordre = { monstre: 0, zone: 1, donjon: 2, pnj: 3 };
        distants.sort((a, b) => (ordre[a.genre] ?? 9) - (ordre[b.genre] ?? 9));
        resultats = locaux.concat(distants).slice(0, 10);
        afficherListe(false, erreur);
      }, 260);
    }

    async function valider(r) {
      fermerListe();
      texte.blur();
      let zones = [];
      if (r.genre === "monstre" && r.zones && r.zones.length) zones = r.zones;
      else if (r.cle && r.cle.startsWith("zone:")) zones = [[+r.cle.slice(5), r.nom]];
      if (zones.length) {
        montrerEtat("Je cherche les cartes de " + (zones.length > 1 ? zones.length + " zones" : "la zone") + "…");
        try {
          const trouvees = await invoke("carte_zones", { ids: zones.map((z) => z[0]) });
          const parId = new Map(trouvees.map((z) => [z.id, z]));
          const sel = {
            titre: r.nom, detail: r.genre === "monstre" ? (zones.length > 1 ? zones.length + " zones" : "1 zone") : r.detail || "",
            zones: zones.map(([id, nom], i) => {
              const z = parId.get(id) || { cartes: [], centre: null, exterieur: true };
              return { id, nom, couleur: COULEURS[i % COULEURS.length], cartes: z.cartes, centre: z.centre, exterieur: z.exterieur };
            }),
            points: [],
          };
          etatFond();
          choisirSelection(sel);
          if (!sel.zones.some((z) => z.cartes.length)) annoncer("DofusDB ne donne aucune carte pour ces zones.", "erreur");
        } catch (e) { etatFond(); annoncer(String(e), "erreur"); }
        return;
      }
      let x = r.x, y = r.y;
      if ((x == null || y == null) && r.cle) {
        try { [x, y] = await invoke("position_resultat", { cle: r.cle }); } catch (e) { annoncer(String(e), "erreur"); return; }
      }
      if (x == null || y == null) { annoncer("Position inconnue pour « " + r.nom + " ».", "erreur"); return; }
      choisirSelection({ titre: r.nom, detail: `[${x},${y}]`, zones: [], points: [{ x, y, nom: r.nom }] });
      copierTravel(x, y, r.nom, false);
    }

    texte.addEventListener("input", chercher);
    texte.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!resultats.length) return;
        e.preventDefault();
        choix = (choix + (e.key === "ArrowDown" ? 1 : resultats.length - 1)) % resultats.length;
        afficherListe(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (resultats[choix]) valider(resultats[choix]);
      } else if (e.key === "Escape") {
        if (!liste.hidden) { e.preventDefault(); e.stopPropagation(); fermerListe(); }
      }
    });
    texte.addEventListener("blur", () => setTimeout(fermerListe, 120));

    // ---------- Souris ----------
    let glisse = null;
    canvas.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      glisse = { x: e.clientX, y: e.clientY, cx: camera.cx, cy: camera.cy, bouge: false };
    });
    window.addEventListener("mousemove", (e) => {
      if (glisse) {
        const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) glisse.bouge = true;
        if (glisse.bouge) {
          camera.cx = glisse.cx - dx / camera.s;
          camera.cy = glisse.cy - dy / (camera.s * RAPPORT);
          if (suivre) { suivre = false; ecrireJSON(CLE_SUIVRE, false); majBoutons(); }
          canvas.classList.add("glisse");
          bulle.hidden = true;
          dessiner();
        }
      }
    });
    window.addEventListener("mouseup", (e) => {
      if (!glisse) return;
      const g = glisse; glisse = null;
      canvas.classList.remove("glisse");
      if (g.bouge || e.target !== canvas) return;
      const rect = canvas.getBoundingClientRect();
      const [x, y] = versMonde(e.clientX - rect.left, e.clientY - rect.top);
      const cle = x + "," + y;
      // Maj + clic : marqueur partagé avec l'équipe par code.
      if (e.shiftKey && !placer) {
        invoke("equipe_message", { genre: "marque", x, y, texte: "" })
          .then(() => annoncer(`📌 [${x},${y}] montré à ton équipe.`))
          .catch((err) => annoncer(String(err), "erreur"));
        return;
      }
      if (placer) {
        basculerPlacer(false);
        invoke("position_definir", { x, y }).catch((err) => annoncer(String(err), "erreur"));
        return;
      }
      if (MONDE.id !== 1) { annoncer(`[${x},${y}] · ${MONDE.nom || nomMonde(MONDE.id)}`); return; }
      const dansZone = zonesDeCase(cle).length > 0 || (objectif?.monde === MONDE.id && objectif.x === x && objectif.y === y) || team.some((t) => t.monde === MONDE.id && t.x === x && t.y === y);
      if (fond && !fond.cases.has(cle) && !dansZone) { annoncer(`Pas de carte connue en [${x},${y}].`, "erreur"); return; }
      copierTravel(x, y, "", true);
    });
    canvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const [x, y] = versMonde(e.clientX - rect.left, e.clientY - rect.top);
      basculerVisite(x, y);
    });
    canvas.addEventListener("mousemove", (e) => {
      if (glisse && glisse.bouge) return;
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      const [x, y] = versMonde(px, py);
      if (!survol || survol[0] !== x || survol[1] !== y) { survol = [x, y]; dessiner(); }
      const cle = x + "," + y;
      const lignes = [`[${x},${y}]`];
      for (const m of marques) if (m.x === x && m.y === y) lignes.push("📌 " + (m.nom || "Équipe") + (m.texte ? " : " + m.texte : ""));
      const c = fond && fond.cases.get(cle);
      if (c) {
        const z = fond.zones[c.sz];
        if (z) lignes.push(z[0] + (fond.regions[z[1]] ? " · " + fond.regions[z[1]] : ""));
      }
      for (const z of zonesDeCase(cle)) lignes.push("● " + z.nom + (selection.titre ? " (" + selection.titre + ")" : ""));
      if (objectif?.monde === MONDE.id && objectif.x === x && objectif.y === y) lignes.push("🎯 " + (objectif.texte || "Objectif de quête") + (objectif.quete ? " (" + objectif.quete + ")" : ""));
      for (const t of team) if (t.monde === MONDE.id && t.x === x && t.y === y) lignes.push("🚩 " + t.perso + " : " + t.texte + " (" + t.quete + ")");
      lignes.push(...repereEn(x, y));
      if (joueur && joueur.x === x && joueur.y === y) lignes.push("◉ Toi" + (joueur.perso ? " (" + joueur.perso + ")" : ""));
      if (placer) lignes.push("📍 Clic : je suis ici");
      if (visitees.has(cle)) lignes.push("✓ déjà visitée");
      bulle.textContent = lignes.join("\n");
      bulle.hidden = false;
      const bw = bulle.offsetWidth, vw = vue.clientWidth;
      bulle.style.left = Math.min(px + 12, vw - bw - 4) + "px";
      bulle.style.top = Math.max(4, py - 8 - bulle.offsetHeight) + "px";
    });
    canvas.addEventListener("mouseleave", () => { survol = null; bulle.hidden = true; dessiner(); });
    function zoomer(facteur, px, py) {
      const { w, h } = taille();
      if (px == null) { px = w / 2; py = h / 2; }
      const avant = [(px - w / 2) / camera.s + camera.cx, (py - h / 2) / (camera.s * RAPPORT) + camera.cy];
      camera.s = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, camera.s * facteur));
      camera.cx = avant[0] - (px - w / 2) / camera.s;
      camera.cy = avant[1] - (py - h / 2) / (camera.s * RAPPORT);
      dessiner();
    }
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomer(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
    q(".km-plus").addEventListener("click", () => zoomer(1.4));
    q(".km-moins").addEventListener("click", () => zoomer(1 / 1.4));
    q(".km-cadrer").addEventListener("click", cadrer);
    q(".km-reset").addEventListener("click", remettreAZero);

    // ---------- Synchronisation entre la fenêtre flottante et l'onglet Outils ----------
    window.addEventListener("storage", (e) => {
      if (e.key === "carte-plan-v1") {
        plan = lirePlan();
        afficherSuivi();
        dessiner();
      } else if (e.key === CLE_VISITEES) { visitees = new Set(lireJSON(CLE_VISITEES, [])); afficherPuces(); dessiner(); }
      else if (e.key === CLE_SELECTION) { selection = preparerSelection(lireJSON(CLE_SELECTION, null)); afficherPuces(); cadrer(); }
      else if (e.key === CLE_TRAVEL) {
        dernierTravel = lireJSON(CLE_TRAVEL, null);
        // Un /travel copié ailleurs (recherche rapide…) : la carte s'y place tout de suite.
        if (dernierTravel) { camera.cx = dernierTravel.x; camera.cy = dernierTravel.y; camera.s = Math.max(camera.s, 12); }
        dessiner();
      } else if (e.key === CLE_MARQUES) {
        marques = lireMarques();
        dessiner();
      } else if (e.key === CLE_CHASSE) {
        chasse = lireJSON(CLE_CHASSE, null);
        // Nouvel indice résolu : on montre le départ et la carte la plus probable.
        if (chasse && chasse.candidats && chasse.candidats.length) cadrerSur([chasse.depart].concat(chasse.candidats.slice(0, 1)).filter(Boolean), 3);
        dessiner();
      } else if (e.key === CLE_TEAM || e.key === CLE_EQUIPE) {
        team = lireTeam();
        afficherSuivi();
        dessiner();
      } else if (e.key === CLE_OBJECTIF) {
        const avant = objectif;
        objectif = lireJSON(CLE_OBJECTIF, null);
        // Le 🎯 vient d'avancer (objectif coché, ici ou dans le guide) : on le dit.
        if (avant && objectif && avant.quete_id != null && avant.quete_id === objectif.quete_id && avant.id !== objectif.id) {
          annoncer(objectif.etape && avant.etape && objectif.etape > avant.etape
            ? "✔ Étape " + objectif.etape + "/" + objectif.etapes + " : " + objectif.texte
            : "✔ Objectif suivant : " + objectif.texte);
        } else if (avant && !objectif && attenteFait) annoncer(avant.collecte ? "Lieux visités • confirme la collecte dans le guide" : "Objectif coché • consulte le guide pour la suite");
        attenteFait = null;
        afficherSuivi();
        // Nouvel objectif : on le montre (avec toi si on te connaît).
        if (objectif && (!avant || avant.x !== objectif.x || avant.y !== objectif.y)) cadrerSur(pointsSelection().slice(0, 2), 4);
        dessiner();
      }
    });

    // ---------- Position et suivi de quête ----------
    function distance(a, b) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
    function nomCase(x, y) {
      const c = fond && fond.cases.get(x + "," + y);
      const z = c && fond.zones[c.sz];
      return z ? z[0] : "";
    }
    // Bouton ✓ : la carte coche l'objectif dans le guide, qui renvoie le suivant.
    let attenteFait = null;
    function cocherObjectif(o) {
      if (o.id == null || o.quete_id == null) return;
      attenteFait = o.id;
      ecrireJSON(CLE_FAIT, { perso: o.perso || "", quete_id: o.quete_id, id: o.id, x:o.x, y:o.y, t: Date.now() });
      setTimeout(() => {
        if (attenteFait === o.id) { attenteFait = null; annoncer("Le guide ne répond pas : ouvre-le une fois (onglet Quêtes).", "erreur"); }
      }, 2500);
    }
    // Clic sur la pastille : la quête change de couleur (gardée, pour toute la team).
    function changerCouleur(o) {
      const choisies = lireJSON(CLE_COULEURS_QUETES, {}) || {};
      const i = COULEURS_QUETES.indexOf(o.couleur);
      choisies[o.quete_id] = COULEURS_QUETES[(i + 1) % COULEURS_QUETES.length];
      ecrireJSON(CLE_COULEURS_QUETES, choisies);
    }
    function ligneQuete(o, principal) {
      const coul = o.couleur || COULEUR_OBJECTIF;
      const ligne = el("div", "km-obj-ligne" + (principal ? "" : " km-obj-team"));
      ligne.style.setProperty("--qc", coul);
      ligne.style.setProperty("--qf", rgba(coul, 0.13));
      ligne.style.setProperty("--qb", rgba(coul, 0.5));
      const pastille = el("button", "km-obj-pastille");
      pastille.title = "Changer la couleur de cette quête sur la carte";
      pastille.addEventListener("click", () => changerCouleur(o));
      const b = el("button", "km-obj");
      b.title = "Copier « /travel " + o.x + "," + o.y + " » : colle-le dans le chat du jeu, puis Entrée";
      const texteObj = el("span", "km-obj-texte");
      texteObj.append(el("b", "", (principal ? "🎯 " : "🚩 " + o.perso + " · ") + (o.quete || "Quête")), el("span", "", " · " + (o.texte || "Objectif")));
      b.append(texteObj);
      if (o.etape && o.etapes) b.append(el("small", "km-obj-etape", o.etape + "/" + o.etapes));
      b.append(el("span", "km-obj-pos", "[" + o.x + "," + o.y + "]"));
      const autreMonde = !o.monde || o.monde !== MONDE.id;
      if (autreMonde) {
        const nom = o.monde ? (nomsMondes[o.monde] || "un autre monde") : "Monde non confirmé";
        b.append(el("small", "km-obj-dist km-obj-monde", "🌐 " + nom));
        b.title += " (objectif dans " + nom + ")";
      } else if (departTournee()) {
        const d = distance(joueur, o);
        b.append(el("small", "km-obj-dist", d === 0 ? "tu y es ✔" : d + " carte" + (d > 1 ? "s" : "")));
      }
      b.addEventListener("click", () => {
        copierTravel(o.x, o.y, o.texte || "", false);
        if (autreMonde) return;
        cadrerSur(principal ? pointsSelection().slice(0, 2) : [[o.x, o.y]].concat(joueur ? [[joueur.x, joueur.y]] : []), 4);
      });
      ligne.append(pastille, b);
      if (o.id != null && o.quete_id != null) {
        const fait = el("button", "km-obj-fait", "✓");
        fait.title = o.collecte ? "Marquer uniquement ce lieu comme visité" : "Objectif fait : le coche dans le guide, le 🎯 passe au suivant";
        fait.addEventListener("click", () => cocherObjectif(o));
        ligne.append(fait);
      }
      return ligne;
    }
    // ---------- Tournée de la team ----------
    // Tous les 🎯/🚩 de la team, remis dans l'ordre du plus proche au plus proche depuis toi.
    function departTournee() {
      return joueur && (joueur.monde ?? 1) === MONDE.id ? joueur : null;
    }
    function arrets() {
      const l = [];
      if (objectif) l.push({ ...objectif, principal: true });
      for (const t of team) l.push(t);
      return l.filter(a => a.monde && a.monde === MONDE.id);
    }
    function ordreTournee() {
      const restants = arrets();
      if (restants.length < 2) return restants;
      let ici = departTournee() || restants[0];
      const ordre = [];
      while (restants.length) {
        let meilleur = 0, d = Infinity;
        restants.forEach((a, i) => { const di = distance(ici, a); if (di < d) { d = di; meilleur = i; } });
        ici = restants.splice(meilleur, 1)[0];
        ordre.push(ici);
      }
      return ordre;
    }
    function prochainArret() {
      const ordre = ordreTournee();
      const ici = departTournee();
      return ordre.find((a) => !ici || distance(ici, a) > 0) || null;
    }
    function nomArret(a) { return (a.principal ? "🎯 " : "🚩 " + a.perso + " · ") + (a.texte || "Objectif"); }
    function ligneTournee() {
      const joueur = departTournee();
      const n = arrets().length;
      const ligne = el("div", "km-tournee-ligne");
      const b = el("button", "km-btn km-tournee" + (tournee ? " actif" : ""), "🧭 Tournée · " + n + " arrêts");
      b.title = "Classe les objectifs du monde affiché par proximité";
      b.addEventListener("click", () => {
        tournee = !tournee; ecrireJSON(CLE_TOURNEE, tournee);
        afficherSuivi();
        if (tournee) cadrerSur(arrets().map((a) => [a.x, a.y]).concat(joueur ? [[joueur.x, joueur.y]] : []), 3);
        else dessiner();
      });
      ligne.append(b);
      if (tournee) {
        const p = prochainArret();
        if (p) {
          const ordre = ordreTournee();
          const suiv = el("button", "km-prochain");
          suiv.title = "Copier « /travel " + p.x + "," + p.y + " » : colle-le dans le chat du jeu, puis Entrée";
          suiv.append(el("b", "", "▶ " + (ordre.indexOf(p) + 1) + ". "), el("span", "km-obj-texte", nomArret(p)), el("span", "km-obj-pos", "[" + p.x + "," + p.y + "]"));
          if (joueur) { const d = distance(joueur, p); suiv.append(el("small", "km-obj-dist", d + " carte" + (d > 1 ? "s" : ""))); }
          suiv.style.setProperty("--qc", p.couleur || COULEUR_OBJECTIF);
          suiv.addEventListener("click", () => {
            copierTravel(p.x, p.y, p.texte || "", false);
            cadrerSur([[p.x, p.y]].concat(joueur ? [[joueur.x, joueur.y]] : []), 4);
          });
          ligne.append(suiv);
        } else ligne.append(el("span", "km-obj-dist", "Tous les arrêts de ce monde sont ici"));
      }
      return ligne;
    }
    function afficherSuivi() {
      suiviQuete.innerHTML = "";
      suiviQuete.hidden = !objectif && !team.length && !plan;
      if (plan) {
        const panel = el("details", "km-plan");
        const summary = el("summary", "", "Parcours · " + plan.name + " · " + plan.pins.length);
        panel.open = planOuvert;
        summary.style.cssText = "color:#ffc283;cursor:pointer;padding:5px";
        panel.append(summary);
        panel.ontoggle = () => { if (panel.isConnected) planOuvert = panel.open; };
        plan.pins.forEach((p,i) => {
          const b = el("button","km-btn", (i+1) + ". " + p.label + " · " + nomMonde(p.monde) + " [" + p.x + "," + p.y + "]");
          b.style.cssText = "display:block;width:100%;white-space:normal;height:auto;text-align:left;padding:5px";
          b.title = "Centrer la carte sur cet arrêt";
          b.onclick = () => {
            if (MONDE.id !== p.monde) {
              annoncer("Sélectionne " + nomMonde(p.monde) + " dans la liste des mondes.");
              return;
            }
            cadrerSur([[p.x,p.y]], 4);
          };
          panel.append(b);
        });
        suiviQuete.append(panel);
      }
      if (objectif) suiviQuete.append(ligneQuete(objectif, true));
      for (const t of team) suiviQuete.append(ligneQuete(t, false));
      if (arrets().length >= 2) suiviQuete.append(ligneTournee());
    }
    function afficherOu() {
      ou.hidden = !joueur;
      if (!joueur) { boiteCorriger.hidden = true; return; }
      let z = joueur.zone || (MONDE.id === 1 ? nomCase(joueur.x, joueur.y) : "");
      if (z && z === joueur.monde_nom) z = "";
      const monde = joueur.monde && joueur.monde !== 1 ? (joueur.monde_nom || "Autre monde") + " · " : "";
      ou.textContent = (joueur.fiable === false ? "◌ Position incertaine · " : "◉ ") + (joueur.perso ? joueur.perso + " : " : "") + monde + "[" + joueur.x + "," + joueur.y + "]" + (z ? " " + z : "") + " · " + (SOURCES[joueur.source] || "");
      ou.classList.toggle("incertaine", joueur.fiable === false);
      // « Corriger » : quand la position vient de l'écran (zone lue) ou qu'elle est incertaine.
      boiteCorriger.hidden = !(joueur.source === "ecran" && (joueur.zone || joueur.fiable === false));
      ou.title = (joueur.source === "ecran" ? "Position lue dans le coin de l'écran de Dofus" : joueur.source === "manuel" ? "Position donnée avec 📍" : "Coordonnées copiées dans le presse-papier") +
        (joueur.confiance != null ? " · confiance " + joueur.confiance + " %" : "") +
        (joueur.fiable === false ? "\nCes coordonnées n'existent pas dans ce monde : choisis le bon monde dans la liste en haut, ou attends la prochaine lecture." : "");
    }
    function recevoirPosition(p) {
      if (!p || p.x == null) return;
      const monde = p.monde == null ? 1 : p.monde;
      const changeMonde = monde !== MONDE.id;
      if (changeMonde) basculerMonde(monde);
      const change = changeMonde || !joueur || joueur.x !== p.x || joueur.y !== p.y;
      joueur = p;
      afficherOu();
      afficherSuivi();
      if (suivre && change) { camera.cx = p.x; camera.cy = p.y; camera.s = Math.max(camera.s, 36); }
      if (objectif?.monde === MONDE.id && p.x === objectif.x && p.y === objectif.y && arriveSignale !== p.x + "," + p.y) {
        arriveSignale = p.x + "," + p.y;
        annoncer("🎯 Tu es sur la carte de l'objectif : " + (objectif.texte || "") );
      } else if (tournee && arriveSignale !== p.x + "," + p.y) {
        const ici = team.find((t) => t.x === p.x && t.y === p.y);
        if (ici) {
          arriveSignale = p.x + "," + p.y;
          const suite = prochainArret();
          annoncer("🧭 Arrêt " + ici.perso + " : " + ici.texte + (suite ? " · ensuite " + nomArret(suite) : ""));
        }
      }
      dessiner();
    }
    // ---------- Couches (zaaps, zaapis, donjons, portails) ----------
    const CLE_COUCHES = "carte-couches";
    const ICONES_COUCHES = { zaap: "🌀", zaapi: "◦", donjon: "🏰", portail: "✨", passage: "🚪", temple: "⛩", atelier: "🔨", hdv: "⚖", service: "🏦" };
    let couches = lireJSON(CLE_COUCHES, { zaap: true });
    let reperes = [];
    let reperesDemandes = false;
    function chargerReperes() {
      if (reperesDemandes) return;
      reperesDemandes = true;
      invoke("carte_reperes").then((r) => { reperes = r || []; dessiner(); }).catch(() => { reperesDemandes = false; });
    }
    function portailsNotes() {
      let d = {};
      try { d = JSON.parse(localStorage.getItem("portails") || "{}") || {}; } catch (_) {}
      return Object.entries(d).map(([nom, p]) => ({ genre: "portail", nom: "Portail " + nom, x: p.x, y: p.y, monde: 1 }));
    }
    function reperesVisibles() {
      const l = reperes.filter((r) => couches[r.genre] && r.monde === MONDE.id);
      return l;
    }
    function dessinerCouches(s, visible) {
      if (!Object.values(couches).some(Boolean)) return;
      chargerReperes();
      const l = reperesVisibles();
      if (!l.length) return;
      const taillePx = Math.max(10, Math.min(18, s * 0.7));
      ctx.font = `${taillePx}px "Segoe UI Emoji", "Segoe UI", sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const r of l) {
        if (r.genre === "zaapi" && s < 8) continue; // trop serrés vus de loin
        if (r.genre === "donjon" && s < 4) continue;
        if (!visible(r.x, r.y)) continue;
        const [px, py] = versEcran(r.x, r.y);
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fillText(ICONES_COUCHES[r.genre], px + 1, py + 1);
        ctx.fillStyle = r.genre === "zaapi" ? "#9fd8ff" : "#fff";
        ctx.fillText(ICONES_COUCHES[r.genre], px, py);
      }
    }
    // Nom du repère sous la souris (bulle de la case).
    function repereEn(x, y) { return reperesVisibles().filter((r) => r.x === x && r.y === y).map((r) => ICONES_COUCHES[r.genre] + " " + r.nom); }
    const boiteCouches = q(".km-couches");
    for (const c of boiteCouches.querySelectorAll("input")) {
      c.checked = !!couches[c.dataset.couche];
      c.addEventListener("change", () => { couches[c.dataset.couche] = c.checked; ecrireJSON(CLE_COUCHES, couches); dessiner(); });
    }
    q(".km-couches-btn").addEventListener("click", () => { boiteCouches.hidden = !boiteCouches.hidden; q(".km-couches-btn").classList.toggle("actif", !boiteCouches.hidden); });
    window.addEventListener("storage", (e) => { if (e.key === "portails" && couches.portail) dessiner(); });
    function majBoutons() {
      q(".km-suivre").classList.toggle("actif", suivre);
      q(".km-calque").classList.toggle("actif", !modeTuiles);
      q(".km-ici").classList.toggle("actif", placer);
    }
    function basculerPlacer(v) {
      placer = v;
      majBoutons();
      if (v) annoncer("📍 Clique sur la case où tu es.");
      dessiner();
    }
    q(".km-ici").addEventListener("click", () => basculerPlacer(!placer));
    q(".km-suivre").addEventListener("click", () => {
      suivre = !suivre; ecrireJSON(CLE_SUIVRE, suivre); majBoutons();
      if (suivre && joueur) { camera.cx = joueur.x; camera.cy = joueur.y; camera.s = Math.max(camera.s, 36); dessiner(); }
      annoncer(suivre ? "La carte suit ta position." : "La carte ne suit plus ta position.");
    });
    q(".km-calque").addEventListener("click", () => { modeTuiles = !modeTuiles; majBoutons(); dessiner(); });
    const caseAuto = q(".km-auto");
    invoke("lire_config").then((c) => { caseAuto.checked = c.position_auto !== false; }).catch(() => { caseAuto.checked = true; });
    caseAuto.addEventListener("change", () => {
      invoke("reglage_position_auto", { active: caseAuto.checked }).catch((e) => annoncer(String(e), "erreur"));
    });
    q(".km-test").addEventListener("click", () => {
      const res = q(".km-test-res");
      let n = 4;
      const tic = async () => {
        if (n > 0) { res.textContent = "Clique sur ta fenêtre Dofus… lecture dans " + n + " s"; n--; setTimeout(tic, 1000); return; }
        res.textContent = "Lecture…";
        try {
          const d = await invoke("position_diagnostic");
          res.textContent = (d.coordonnees ? "✔ Lu : [" + d.coordonnees[0] + "," + d.coordonnees[1] + "]" : "✖ Pas de coordonnées trouvées") +
            (d.zone ? "\nZone : " + d.zone.nom + " (" + nomMonde(d.zone.monde) + ")" : "\nZone : pas reconnue") +
            "\nTexte vu : " + (d.texte || "(rien)").replace(/\n/g, " | ") + "\nCapture : " + d.image +
            (d.essais && d.essais.length ? "\n\nEssais :\n" + d.essais.map((e, i) => (i + 1) + ". " + e).join("\n") : "");
          // Bouton pour copier tout le diagnostic (à coller dans la discussion).
          const copie = document.createElement("button");
          copie.className = "lien";
          copie.textContent = "📋 Copier le diagnostic";
          const texte = res.textContent;
          copie.addEventListener("click", () => { try { navigator.clipboard.writeText(texte); copie.textContent = "✔ Copié"; } catch (_) {} });
          res.appendChild(document.createElement("br"));
          res.appendChild(copie);
        } catch (e) { res.textContent = "✖ " + String(e); }
      };
      tic();
    });
    // ---------- Mondes ----------
    const choixMonde = q(".km-monde"), corrigerMonde = q(".km-corriger-monde"), boiteCorriger = q(".km-corriger");
    // « Corriger » (2 clics) : la zone lue est rattachée au bon monde, et c'est retenu.
    corrigerMonde.addEventListener("change", () => {
      const id = +corrigerMonde.value;
      if (!id || !joueur) return;
      const zone = joueur.zone || "";
      invoke("position_corriger", { zone, monde: id })
        .then(() => { annoncer("✔ " + (zone ? "« " + zone + " » est maintenant rattachée à " : "Monde corrigé : ") + nomMonde(id) + ". (⚙ Position › Mes corrections pour annuler)"); if (q(".km-corrections").open) afficherCorrections(); })
        .catch((e) => annoncer(String(e), "erreur"))
        .finally(() => { corrigerMonde.value = ""; });
    });
    // « Mes corrections » : chaque zone rattachée à la main, avec ✕ pour l'oublier (0.56.5).
    async function afficherCorrections() {
      const zone = q(".km-corrections-liste");
      let l = {};
      try { l = (await invoke("position_corrections")) || {}; } catch (_) {}
      zone.replaceChildren();
      const noms = Object.keys(l);
      if (!noms.length) { zone.append(el("div", "km-vide", "Aucune correction.")); return; }
      for (const z of noms) {
        const ligne = el("div", "km-correction", "« " + z + " » → " + nomMonde(l[z]) + " ");
        const x = el("button", "lien", "✕ oublier");
        x.title = "Oublier cette correction";
        x.addEventListener("click", () => invoke("position_oublier_correction", { zone: z }).then(afficherCorrections).then(() => annoncer("✔ Correction oubliée.")).catch((e) => annoncer(String(e), "erreur")));
        ligne.append(x);
        zone.append(ligne);
      }
    }
    q(".km-corrections").addEventListener("toggle", () => { if (q(".km-corrections").open) afficherCorrections(); });
    // Assistant de calibration : 3 s pour cliquer sur Dofus, puis essais de plusieurs zones.
    const boiteCalib = q(".km-calibration");
    function calibrer() {
      const res = q(".km-test-res");
      q(".km-reglages").open = true;
      boiteCalib.hidden = true;
      let n = 3;
      const tic = async () => {
        if (n > 0) { res.textContent = "Clique sur ta fenêtre Dofus… calibration dans " + n + " s"; n--; setTimeout(tic, 1000); return; }
        res.textContent = "Calibration…";
        try {
          const essais = await invoke("position_calibrer");
          const bon = essais.find((e) => e.retenu);
          res.textContent = (bon
            ? "✔ Calibré : zone " + bon.largeur + " % × " + bon.hauteur + " % · [" + bon.coordonnees[0] + "," + bon.coordonnees[1] + "]" + (bon.zone ? " · " + bon.zone.nom + " (" + nomMonde(bon.zone.monde) + ")" : " · zone non reconnue")
            : "✖ Coordonnées introuvables : vérifie qu'elles sont bien affichées en haut à gauche de Dofus, puis recommence.") +
            "\n" + essais.map((e) => (e.retenu ? "★ " : "· ") + e.largeur + "×" + e.hauteur + " % : " + (e.coordonnees ? "[" + e.coordonnees.join(",") + "]" : "rien") + (e.zone ? " " + e.zone.nom : "")).join("\n");
          if (bon) annoncer("🎯 Position calibrée.");
        } catch (e) { res.textContent = "✖ " + String(e); }
      };
      tic();
    }
    q(".km-calibrer").addEventListener("click", calibrer);
    q(".km-calibrer-vite").addEventListener("click", calibrer);
    q(".km-calibration-non").addEventListener("click", () => { boiteCalib.hidden = true; });
    try {
      tauri.event.listen("calibration-conseillee", (e) => {
        const d = e.payload || {};
        q(".km-calibration-texte").textContent = d.premiere ? "Première fois : vérifions la lecture de ta position." : "Taille ou échelle d'écran changée (" + (d.ecran || "") + ") : on revérifie ?";
        boiteCalib.hidden = false;
      });
    } catch (_) {}
    // ---------- Bouton d'état de la position (toujours visible, 0.56.4) ----------
    // Vert : lue à l'écran depuis moins de 20 s. Orange : lecture douteuse. Rouge clignotant :
    // rien lu → un clic lance le calibrage. Gris : lecture automatique coupée.
    const boutonPos = q(".km-pos");
    let derniereLectureEcran = 0;
    let derniereFiable = true;
    let bandeauAutoMontre = false;
    const debutCarte = Date.now();
    function etatPosition() {
      if (!caseAuto.checked) return ["off", "Position manuelle", "Lecture automatique coupée : 📍 puis clic sur ta case, ou rallume-la dans ⚙ Position."];
      const recente = Date.now() - derniereLectureEcran < 20000;
      if (recente && !derniereFiable) return ["doute", "Position douteuse", "Lecture pas sûre : clique pour calibrer."];
      if (recente) return ["ok", "Position auto", "Position lue dans le coin de l'écran de Dofus."];
      return ["rien", "Position non lue · Calibrer", "Kompagnon ne lit pas ta position : clique ici, puis clique sur ta fenêtre Dofus pendant le calibrage."];
    }
    function majBoutonPos() {
      const [cle, texteBouton, titre] = etatPosition();
      if (boutonPos.dataset.etat !== cle) boutonPos.dataset.etat = cle;
      const libelle = q(".km-pos-texte");
      if (libelle.textContent !== texteBouton) libelle.textContent = texteBouton;
      if (boutonPos.title !== titre) boutonPos.title = titre;
      // Rien lu depuis 45 s alors que la lecture est allumée : on propose le calibrage une fois.
      if (cle === "rien" && !bandeauAutoMontre && Date.now() - debutCarte > 45000) {
        bandeauAutoMontre = true;
        q(".km-calibration-texte").textContent = "Ta position n'est pas lue dans le coin de l'écran : on calibre ? (clique sur ta fenêtre Dofus pendant le décompte)";
        boiteCalib.hidden = false;
      }
    }
    boutonPos.addEventListener("click", () => {
      const reglages = q(".km-reglages");
      reglages.open = true;
      const cle = boutonPos.dataset.etat;
      if (cle === "rien" || cle === "doute") calibrer();
      reglages.scrollIntoView({ block: "nearest" });
    });
    try { tauri.event.listen("position-joueur", (e) => { if (e.payload && e.payload.source === "ecran") { derniereLectureEcran = Date.now(); derniereFiable = e.payload.fiable !== false; } majBoutonPos(); }); } catch (_) {}
    // Donjon repéré d'après le nom de zone : simple proposition, la fiche s'ouvre sur un clic.
    const banDonjon = q(".km-donjon");
    let donjonVu = null;
    q(".km-donjon-ouvrir").addEventListener("click", () => {
      banDonjon.hidden = true;
      if (donjonVu) invoke("donjon_ouvrir_fiche", { id: donjonVu.id }).catch(() => {});
    });
    q(".km-donjon-fermer").addEventListener("click", () => { banDonjon.hidden = true; });
    try {
      tauri.event.listen("donjon-detecte", (e) => {
        donjonVu = e.payload && e.payload.id ? e.payload : null;
        banDonjon.hidden = !(donjonVu && donjonVu.suggere);
        if (donjonVu) q(".km-donjon-nom").textContent = "⚔ Donjon repéré : " + donjonVu.nom;
      });
    } catch (_) {}
    // Signe de vie de la lecture (toutes les 3 s, même sans changement de case) : le bouton ne
    // passe plus au rouge quand on reste sur place. « pause » = Dofus pas devant : état gardé.
    try {
      tauri.event.listen("position-lecture", (e) => {
        const d = e.payload || {};
        if (d.pause) { if (Date.now() - derniereLectureEcran < 20000) derniereLectureEcran = Date.now(); }
        else { derniereLectureEcran = Date.now(); derniereFiable = d.fiable !== false; }
        // Lecture sûre dans un autre monde (sortie de donjon ou de dimension) : la carte suit tout
        // de suite, sans attendre que la position change (0.59.7).
        if (d.fiable && d.monde != null && d.monde !== MONDE.id && !+choixMonde.value) basculerMonde(d.monde);
        majBoutonPos();
      });
    } catch (_) {}
    caseAuto.addEventListener("change", majBoutonPos);
    setInterval(majBoutonPos, 2000);
    setTimeout(majBoutonPos, 300);
    window.__etatPosition = () => boutonPos.dataset.etat;
    // Journal de diagnostic.
    let lignesJournal = [];
    async function afficherJournal() {
      try { lignesJournal = await invoke("position_journal"); } catch (_) { lignesJournal = []; }
      const zone = q(".km-journal-liste");
      zone.replaceChildren();
      if (!lignesJournal.length) { zone.append(el("div", "km-vide", "Aucune lecture pour l'instant.")); return; }
      for (const l of lignesJournal.slice().reverse()) {
        const d = new Date(l.date * 1000);
        const heure = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + ":" + String(d.getSeconds()).padStart(2, "0");
        const ligne = el("div", "km-journal-ligne" + (l.fiable ? "" : " incertaine"),
          heure + "  " + (l.coordonnees ? "[" + l.coordonnees.join(",") + "]" : "rien de lisible") + "  " + nomMonde(l.monde) + (l.zone ? " · " + l.zone : "") + "  " + l.confiance + " %" + (l.source !== "ecran" ? " (" + (SOURCES[l.source] || l.source) + ")" : ""));
        zone.append(ligne);
      }
    }
    q(".km-journal").addEventListener("toggle", () => { if (q(".km-journal").open) afficherJournal(); });
    q(".km-journal-copier").addEventListener("click", async () => {
      await afficherJournal();
      const texte = "Journal de position Kompagnon (" + lignesJournal.length + " lectures)\n" + lignesJournal.map((l) =>
        [new Date(l.date * 1000).toISOString(), l.coordonnees ? l.coordonnees.join(",") : "-", l.monde, l.zone || "-", l.confiance + "%", l.fiable ? "fiable" : "incertaine", l.source].join(" | ")).join("\n");
      invoke("copier", { texte }).then(() => annoncer("Journal copié.")).catch((e) => annoncer(String(e), "erreur"));
    });
    let mondes = [];
    function nomMonde(id) {
      if (!id) return "carte locale";
      const m = mondes.find((m) => m.id === id);
      return m ? m.nom : "monde " + id;
    }
    const CLE_ZOOM = "carte-zoom-monde";
    function basculerMonde(id) {
      const zooms = lireJSON(CLE_ZOOM, {}) || {};
      zooms[MONDE.id] = camera.s;
      ecrireJSON(CLE_ZOOM, zooms);
      geometrie(id === 1 ? null : mondes.find((m) => m.id === id) || { id, nom: nomMonde(id) });
      if (zooms[MONDE.id]) camera.s = zooms[MONDE.id];
      racine.dataset.monde = String(MONDE.id);
      if (!joueur) cadrer();
      afficherSuivi();
      dessiner();
    }
    chargerMondes(invoke).then((l) => {
      mondes = l;
      if (plan) afficherSuivi();
      // Les mondes qu'on visite vraiment d'abord, puis le reste par ordre alphabétique.
      const premiers = [1, 2, 13, 14, 15, 16, 34, 42, 43];
      const tries = l.slice().sort((a, b) => {
        const ia = premiers.indexOf(a.id), ib = premiers.indexOf(b.id);
        if (ia !== ib) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        return a.nom.localeCompare(b.nom, "fr");
      });
      for (const m of tries) {
        const o = document.createElement("option");
        o.value = String(m.id);
        o.textContent = m.nom;
        choixMonde.append(o);
        corrigerMonde.append(o.cloneNode(true));
      }
      return invoke("lire_config");
    }).then((c) => {
      if (c && c.monde_force) { choixMonde.value = String(c.monde_force); basculerMonde(c.monde_force); }
      if (joueur && joueur.monde != null && joueur.monde !== MONDE.id) basculerMonde(joueur.monde);
    }).catch(() => {});
    choixMonde.addEventListener("change", () => {
      const id = +choixMonde.value;
      if (id) basculerMonde(id);
      invoke("position_monde", { monde: id })
        .then(() => annoncer(id ? "🌍 Monde choisi : " + nomMonde(id) + " (passe avant la lecture de l'écran)." : "🌍 Monde automatique : d'après le nom de zone lu à l'écran."))
        .catch((e) => annoncer(String(e), "erreur"));
    });

    try { tauri.event.listen("position-joueur", (e) => recevoirPosition(e.payload)); } catch (_) {}
    invoke("position_actuelle", { perso: null }).then(recevoirPosition).catch(() => {});

    new ResizeObserver(actualiserVue).observe(vue);
    document.addEventListener("visibilitychange", actualiserVue);
    let signalRecu = false;
    tauri.event.listen("visibilite-carte", ({ payload }) => {
      signalRecu = true;
      fenetreVisible = payload;
      actualiserVue();
    }).then(async () => {
      // La fenêtre peut avoir été masquée avant le chargement du document.
      const visible = await tauri.window.getCurrentWindow().isVisible();
      if (!signalRecu && typeof visible === "boolean") {
        fenetreVisible = visible;
        actualiserVue();
      }
    }).catch(() => {});
    actualiserVue();

    // ---------- Fond ----------
    // Message sur le fond (chargement, panne) : remis après un message passager.
    let messageFond = ["", false];
    function etatFond(t, bouton) {
      if (t !== undefined) messageFond = [t, !!bouton];
      montrerEtat(messageFond[0], messageFond[1]);
    }
    async function demarrerFond(forcer) {
      etatFond("Chargement de la carte du monde…");
      try {
        fond = await chargerFond(invoke, forcer);
        etatFond("");
        afficherOu();
      } catch (e) {
        etatFond("Carte du monde indisponible (" + String(e) + "). Les zones restent cherchables.", true);
      }
      cadrer();
    }
    try {
      tauri.event.listen("carte-progres", (e) => {
        if (fond) return;
        const [quoi, n, total] = e.payload || [];
        etatFond(`Première ouverture : téléchargement de la carte du monde (${quoi} ${n}/${total})…`);
      });
    } catch (_) {}

    selection = preparerSelection(selection);
    afficherPuces();
    afficherSuivi();
    majBoutons();
    requestAnimationFrame(cadrer);
    demarrerFond(false);
    if (options.focus) setTimeout(() => texte.focus(), 50);

    const api = {
      versEcran, cadrer, remettreAZero,
      effacerObjectifDuo(){if(duoPin){duoPin=null;dessiner()}},
      centrerObjectif(x,y,monde){
        if((monde??1)!==MONDE.id){
          annoncer(document.documentElement.lang==="en"?"Select the matching world first.":"Sélectionne "+nomMonde(monde??1)+" dans la liste des mondes.");
          return;
        }
        duoPin={x,y,monde:MONDE.id};
        cadrerSur([[x,y]],4);
      },
      etat: () => ({ monde: MONDE.id, camera: { ...camera }, visitees: Array.from(visitees), selection, fond: !!fond, joueur, objectif, team, tournee, ordre: ordreTournee(), suivre, placer, modeTuiles }),
      focus: () => texte.focus(),
    };
    racine.__carte = api;
    return api;
  }

  window.KompagnonCarte = { monter };
})();
