// Mini-map de Kompagnon : la carte du monde des Douze, dessinée case par case à partir des
// données publiques de DofusDB (aucune image du jeu reprise).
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
  const COULEURS = ["#e6b450", "#5fb3f0", "#e2714f", "#a3c95a", "#c38cf0", "#f08cc3", "#5fe0c8", "#f0d25f"];
  const ZOOM_MIN = 2.5, ZOOM_MAX = 40;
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
        <button class="km-btn km-reset" title="Effacer les marqueurs et décocher toutes les cases">↺</button>
      </div>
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
        </div>
      </div>
      <div class="km-pied">Clic : /travel copié + case cochée · Clic droit : cocher/décocher · Molette : zoom</div>
      <div class="km-toast" hidden></div>`;
    const q = (s) => racine.querySelector(s);
    const texte = q(".km-texte"), liste = q(".km-resultats"), puces = q(".km-zones");
    const vue = q(".km-vue"), canvas = q("canvas"), bulle = q(".km-bulle"), etat = q(".km-etat"), toast = q(".km-toast");
    const ctx = canvas.getContext("2d");

    let fond = null;
    let camera = { cx: 0, cy: -10, s: 5 };
    let selection = lireJSON(CLE_SELECTION, null);
    let visitees = new Set(lireJSON(CLE_VISITEES, []));
    let dernierTravel = lireJSON(CLE_TRAVEL, null);
    let survol = null;
    let resultats = [], choix = 0, numero = 0;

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
    function versEcran(x, y) {
      const { w, h } = taille();
      return [w / 2 + (x - camera.cx) * camera.s, h / 2 + (y - camera.cy) * camera.s];
    }
    function versMonde(px, py) {
      const { w, h } = taille();
      return [Math.round((px - w / 2) / camera.s + camera.cx), Math.round((py - h / 2) / camera.s + camera.cy)];
    }
    function cadrerSur(points, marge = 3) {
      if (!points.length) return;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const { w, h } = taille();
      camera.cx = (x0 + x1) / 2;
      camera.cy = (y0 + y1) / 2;
      const s = Math.min((w || 300) / (x1 - x0 + 1 + marge * 2), (h || 240) / (y1 - y0 + 1 + marge * 2));
      camera.s = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, s));
      dessiner();
    }
    function pointsSelection() {
      if (!selection) return [];
      const pts = [];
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
    function dessiner() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0f0c09";
      ctx.fillRect(0, 0, w, h);
      const s = camera.s;
      const espace = s >= 7 ? 1 : 0;
      const [mx0, my0] = versMonde(0, 0), [mx1, my1] = versMonde(w, h);
      const visible = (x, y) => x >= mx0 - 1 && x <= mx1 + 1 && y >= my0 - 1 && y <= my1 + 1;
      // Fond : une case par carte, teintée selon la région.
      if (fond) {
        for (const [cle, c] of fond.cases) {
          const i = cle.indexOf(",");
          const x = +cle.slice(0, i), y = +cle.slice(i + 1);
          if (!visible(x, y)) continue;
          const [px, py] = versEcran(x, y);
          ctx.fillStyle = couleurRegion(c.region);
          ctx.fillRect(px - s / 2, py - s / 2, s - espace, s - espace);
        }
      } else {
        // Pas encore de fond : un quadrillage pour se repérer quand même.
        ctx.strokeStyle = "rgba(230,180,80,0.08)";
        ctx.lineWidth = 1;
        const pas = s < 6 ? 10 : 5;
        for (let x = Math.floor(mx0 / pas) * pas; x <= mx1; x += pas) { const [px] = versEcran(x, 0); ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke(); }
        for (let y = Math.floor(my0 / pas) * pas; y <= my1; y += pas) { const [, py] = versEcran(0, y); ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke(); }
      }
      // Zones choisies : cases colorées, cases déjà visitées cochées.
      for (const z of (selection && selection.zones) || []) {
        for (const [x, y] of z.cartes) {
          if (!visible(x, y)) continue;
          const [px, py] = versEcran(x, y);
          const vue_ = visitees.has(x + "," + y);
          ctx.globalAlpha = vue_ ? 0.3 : 0.85;
          ctx.fillStyle = z.couleur;
          ctx.fillRect(px - s / 2, py - s / 2, s - espace, s - espace);
          ctx.globalAlpha = 1;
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
          ctx.beginPath();
          ctx.moveTo(px - s * 0.28, py);
          ctx.lineTo(px - s * 0.06, py + s * 0.22);
          ctx.lineTo(px + s * 0.3, py - s * 0.25);
          ctx.stroke();
        }
      }
      // Noms des régions quand on voit large.
      if (fond && s >= 3 && s < 16) {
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
      for (const z of (selection && selection.zones) || []) if (z.centre) epingle(z.centre[0], z.centre[1], z.couleur);
      for (const p of (selection && selection.points) || []) epingle(p.x, p.y, "#e6b450");
      // Dernier /travel copié (ici ou dans la recherche rapide) : losange doré.
      if (dernierTravel) {
        const [px, py] = versEcran(dernierTravel.x, dernierTravel.y);
        const r = Math.max(4, Math.min(7, s * 0.4));
        ctx.beginPath(); ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py); ctx.closePath();
        ctx.lineWidth = 2; ctx.strokeStyle = "#f6d88a"; ctx.stroke();
      }
      // Case survolée.
      if (survol) {
        const [px, py] = versEcran(survol[0], survol[1]);
        ctx.lineWidth = 1.5; ctx.strokeStyle = "#f6d88a";
        ctx.strokeRect(px - s / 2 - 0.5, py - s / 2 - 0.5, s + 1 - espace, s + 1 - espace);
      }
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
          camera.cy = glisse.cy - dy / camera.s;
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
      const dansZone = zonesDeCase(cle).length > 0;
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
      const c = fond && fond.cases.get(cle);
      if (c) {
        const z = fond.zones[c.sz];
        if (z) lignes.push(z[0] + (fond.regions[z[1]] ? " · " + fond.regions[z[1]] : ""));
      }
      for (const z of zonesDeCase(cle)) lignes.push("● " + z.nom + (selection.titre ? " (" + selection.titre + ")" : ""));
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
      const avant = [(px - w / 2) / camera.s + camera.cx, (py - h / 2) / camera.s + camera.cy];
      camera.s = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, camera.s * facteur));
      camera.cx = avant[0] - (px - w / 2) / camera.s;
      camera.cy = avant[1] - (py - h / 2) / camera.s;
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
      if (e.key === CLE_VISITEES) { visitees = new Set(lireJSON(CLE_VISITEES, [])); afficherPuces(); dessiner(); }
      else if (e.key === CLE_SELECTION) { selection = preparerSelection(lireJSON(CLE_SELECTION, null)); afficherPuces(); cadrer(); }
      else if (e.key === CLE_TRAVEL) {
        dernierTravel = lireJSON(CLE_TRAVEL, null);
        // Un /travel copié ailleurs (recherche rapide…) : la carte s'y place tout de suite.
        if (dernierTravel) { camera.cx = dernierTravel.x; camera.cy = dernierTravel.y; camera.s = Math.max(camera.s, 12); }
        dessiner();
      }
    });

    new ResizeObserver(() => dessiner()).observe(vue);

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
    requestAnimationFrame(cadrer);
    demarrerFond(false);
    if (options.focus) setTimeout(() => texte.focus(), 50);

    const api = {
      versEcran, cadrer, remettreAZero,
      etat: () => ({ camera: { ...camera }, visitees: Array.from(visitees), selection, fond: !!fond }),
      focus: () => texte.focus(),
    };
    racine.__carte = api;
    return api;
  }

  window.KompagnonCarte = { monter };
})();
