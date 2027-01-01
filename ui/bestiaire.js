// Bestiaire complet (feuille de route 0.56), onglet Donjons.
// Familles de monstres groupées par grande famille (dont les 6 familles de La Source), recherche
// par nom, fiche : niveaux, PV, résistances et faiblesse, butins (taux), zones → /travel.
// Données du jeu : DofusDB (licence LPNC-IA 1.0).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("section-bestiaire")) return;
  const invoke = window.__TAURI__.core.invoke;
  const ELEMENTS = { neutre: "⚪ Neutre", terre: "🟤 Terre", feu: "🔴 Feu", eau: "🔵 Eau", air: "🟢 Air" };
  const familyName=name=>localStorage.getItem("langue")==="en" && Object.hasOwn(window.familyEN||{},name)?window.familyEN[name]:name;
  let familles = [];
  let charge = false;
  let monstres = [];
  let choisi = null;
  let numero = 0;
  const dire = (t, type) => { if (window.message) window.message(t, type); };
  const nb = (n) => Number(n).toLocaleString("fr-FR");
  const niveaux = (m) => (m.niveau_min === m.niveau_max ? "Niv. " + m.niveau_min : "Niv. " + m.niveau_min + "-" + m.niveau_max);

  async function chargerFamilles() {
    if (charge) return;
    charge = true;
    try {
      familles = await invoke("bestiaire_familles");
    } catch (e) {
      charge = false;
      $("bestiaire-liste").innerHTML = "";
      const li = document.createElement("li");
      li.className = "vide";
      li.textContent = "✖ " + String(e) + " ";
      const b = document.createElement("button");
      b.className = "lien";
      b.textContent = "↻ Réessayer";
      b.addEventListener("click", chargerFamilles);
      li.append(b);
      $("bestiaire-liste").append(li);
      return;
    }
    const sel = $("bestiaire-famille");
    sel.innerHTML = '<option value="">Choisis une famille…</option>';
    let groupe = null, og = null;
    for (const f of familles) {
      if (f.groupe_nom !== groupe) {
        groupe = f.groupe_nom;
        og = document.createElement("optgroup");
        og.label = familyName(groupe || "Autres");
        sel.append(og);
      }
      const o = document.createElement("option");
      o.value = String(f.id);
      o.textContent = familyName(f.nom) + " (" + f.monstres.length + ")";
      og.append(o);
    }
  }

  async function lister(args) {
    const n = ++numero;
    const ul = $("bestiaire-liste");
    ul.innerHTML = '<li class="vide">Chargement…</li>';
    try {
      monstres = await invoke("bestiaire_monstres", args);
    } catch (e) {
      if (n === numero) ul.innerHTML = "";
      const li = document.createElement("li");
      li.className = "vide";
      li.textContent = "✖ " + String(e);
      ul.append(li);
      return;
    }
    if (n !== numero) return;
    ul.innerHTML = "";
    if (!monstres.length) { ul.innerHTML = '<li class="vide">Aucun monstre.</li>'; return; }
    for (const m of monstres) {
      const li = document.createElement("li");
      li.dataset.id = m.id;
      li.className = m.id === choisi ? "actif" : "";
      const niv = document.createElement("span");
      niv.className = "niv";
      niv.textContent = m.niveau_max || "";
      const nom = document.createElement("span");
      nom.className = "nom";
      nom.textContent = (m.boss ? "👑 " : m.archi ? "⭐ " : "") + m.nom;
      li.append(niv, nom);
      portraitMonstre(li, m);
      li.title = niveaux(m) + (m.boss ? " · boss" : "") + (m.archi ? " · archimonstre" : "");
      li.addEventListener("click", () => ouvrir(m.id));
      ul.append(li);
    }
  }

  function bloc(titre) {
    const d = document.createElement("div");
    d.className = "df-bloc";
    const h = document.createElement("h3");
    h.textContent = titre;
    d.append(h);
    return d;
  }

  async function ouvrir(id) {
    choisi = id;
    for (const li of $("bestiaire-liste").children) li.classList.toggle("actif", li.dataset.id === String(id));
    const f = $("bestiaire-fiche");
    f.hidden = false;
    f.textContent = "Chargement…";
    let m;
    try { m = await invoke("bestiaire_monstre", { id }); } catch (e) { f.textContent = "✖ " + String(e); return; }
    if (choisi !== id) return;
    f.innerHTML = "";
    const h = document.createElement("h3");
    h.className = "df-nom";
    h.textContent = (m.boss ? "👑 " : m.archi ? "⭐ " : "") + m.nom;
    const infos = document.createElement("p");
    infos.className = "df-infos";
    infos.textContent = [m.famille, niveaux(m), (m.pv_min === m.pv_max ? nb(m.pv_max) : nb(m.pv_min) + "-" + nb(m.pv_max)) + " PV", m.pa + " PA · " + m.pm + " PM"].filter(Boolean).join(" · ");
    portraitMonstre(h, m, "grand");
    f.append(h, infos);
    // Résistances (dernier grade) et faiblesse.
    const r = bloc("Résistances (grade max) · Faiblesse : " + m.faiblesses.map((e) => ELEMENTS[e]).join(", "));
    const cases = document.createElement("div");
    cases.className = "df-res";
    for (const e of Object.keys(ELEMENTS)) {
      const c = document.createElement("span");
      c.className = "df-res-case" + (m.faiblesses.includes(e) ? " faible" : "");
      c.textContent = ELEMENTS[e] + " " + m.resistances[e] + " %";
      cases.append(c);
    }
    r.append(cases);
    f.append(r);
    // Zones : clic = /travel vers le centre de la zone.
    const z = bloc("Où le trouver");
    if (!m.zones.length) z.append(document.createTextNode("Zone non fournie par DofusDB (donjon, quête ou invocation)."));
    for (const [zid, nom] of m.zones) {
      const b = document.createElement("button");
      b.className = "bouton-texte";
      b.textContent = "🗺 " + nom;
      b.title = "Copie le /travel vers cette zone";
      b.addEventListener("click", async () => {
        try {
          const [x, y] = await invoke("position_resultat", { cle: "zone:" + zid });
          await invoke("copier", { texte: "/travel " + x + "," + y });
          try { localStorage.setItem("carte-dernier-travel", JSON.stringify({ x, y, nom })); } catch (_) {}
          dire("Copié : /travel " + x + "," + y + " (" + nom + ")");
        } catch (e) { dire(String(e), "erreur"); }
      });
      z.append(b, " ");
    }
    f.append(z);
    // Butins.
    const bu = bloc("Butins (" + m.butins.length + ")");
    if (!m.butins.length) bu.append(document.createTextNode("Aucun butin connu."));
    const ul = document.createElement("ul");
    ul.className = "bestiaire-butins";
    for (const b of m.butins) {
      const li = document.createElement("li");
      const taux = b.taux_min === b.taux_max ? b.taux_max + " %" : b.taux_min + "-" + b.taux_max + " %";
      const nom = document.createElement("button");
      nom.className = "lien";
      nom.textContent = gameText.item(b.id,b.nom);
      nom.title = "Copier le nom (hôtel de vente)";
      nom.addEventListener("click", () => invoke("copier", { texte: gameText.item(b.id,b.nom) }).then(() => dire("Copié : " + gameText.item(b.id,b.nom))).catch(() => {}));
      const t = document.createElement("span");
      t.className = "taux";
      t.textContent = taux;
      panierCommun.image(nom,b.id);
      li.append(nom, " ", t,panierCommun.action([{id:b.id,nom:b.nom,quantite:1}]));
      ul.append(li);
    }
    if(m.butins.length){
      const search=document.createElement("input");
      search.type="search";
      search.placeholder="Filtrer les butins…";
      search.setAttribute("aria-label","Filtrer les butins");
      const count=document.createElement("small");
      count.setAttribute("role","status");
      const norm=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
      search.oninput=()=>{
        let n=0;
        const q=norm(search.value.trim());
        for(const li of ul.children){
          li.hidden=!norm(li.querySelector("button").textContent).includes(q);
          if(!li.hidden)n++;
        }
        count.textContent=n ? " "+n+" / "+m.butins.length : " Aucun résultat";
      };
      bu.append(search,count);
    }
    bu.append(ul);
    f.append(bu);
  }

  $("bestiaire-famille").addEventListener("change", () => {
    const id = +$("bestiaire-famille").value;
    $("bestiaire-cherche").value = "";
    if (id) lister({ famille: id, texte: null });
  });
  let minuterie = null;
  $("bestiaire-cherche").addEventListener("input", () => {
    clearTimeout(minuterie);
    const t = $("bestiaire-cherche").value.trim();
    if (t.length < 2) return;
    minuterie = setTimeout(() => { $("bestiaire-famille").value = ""; lister({ famille: null, texte: t }); }, 300);
  });
  // Chargé à la première ouverture de l'onglet Donjons.
  const panneau = $("section-bestiaire").closest(".panneau");
  const observer = new MutationObserver(() => { if (panneau && !panneau.hidden) chargerFamilles(); });
  if (panneau) observer.observe(panneau, { attributes: true, attributeFilter: ["hidden"] });
  if (!panneau || !panneau.hidden) chargerFamilles();
  window.__bestiaire = { ouvrir, lister };
})();
