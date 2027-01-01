// FR/EN : traduit les textes fixes de la fenêtre principale quand la langue est l'anglais.
// Choix gardé dans localStorage « langue » ; changer de langue recharge la fenêtre.
(function () {
  const langue = localStorage.getItem("langue") === "en" ? "en" : "fr";
  document.documentElement.lang = langue;
  const choix = document.getElementById("langue");
  if (choix) {
    choix.value = langue;
    choix.addEventListener("change", () => {
      localStorage.setItem("langue", choix.value === "en" ? "en" : "fr");
      // Laisse le temps au navigateur d'enregistrer le choix avant de recharger.
      setTimeout(() => location.reload(), 300);
    });
  }
  const welcome = document.getElementById("welcome-language");
  if (welcome && !["fr","en"].includes(localStorage.getItem("langue"))) {
    welcome.hidden = false;
    for (const button of welcome.querySelectorAll("[data-lang]")) {
      button.onclick = () => {
        const selected = button.dataset.lang;
        localStorage.setItem("langue",selected);
        localStorage.setItem("setup-offer","1");
        welcome.hidden = true;
        document.dispatchEvent(new Event("setup-language"));
        choix.value = selected;
        if (selected !== langue) location.reload();
      };
    }
  }
  const dico = window.KOMPAGNON_EN || {};
  if (langue !== "en") return;

  const ATTRS = ["title", "placeholder", "aria-label", "label"];
  const normal = (s) => s.replace(/\s+/g, " ").trim();
  function traduireTexte(n) {
    const brut = n.nodeValue;
    if (!brut || !brut.trim()) return;
    const update = normal(brut).match(/^⬆ Nouvelle version ([0-9.]+) disponible\.$/);
    if (update) { n.nodeValue = "⬆ Version "+update[1]+" available."; return; }
    const key=normal(brut);
    let t = Object.hasOwn(dico,key) ? dico[key] : undefined;
    if(t===undefined){
      const dynamic=window.translateControl(key).replace(/^Dégâts reçus : (.+) sur (.+) · réduction (.+)$/,"Damage taken · $1 of $2 · reduction $3")
        .replace(/^joué · (.+) connecté$/,"played · $1 online")
        .replace(/^Écran (\d+) (.+)$/,"Display $1 $2").replace(/ · principal$/," · primary")
        .replace(/^🗓 Cette semaine · remise lundi à minuit, dans (.+)$/,"🗓 This week · resets Monday at midnight in $1")
        .replace(/^niv\. (\d+)$/,"Lvl. $1").replace(/^niveau (\d+)$/,"Level $1")
        .replace(/^Toutes les quêtes (\(\d+\))$/,"All quests $1")
        .replace(/^dès le niveau (\d+)$/,"From level $1");
      if(dynamic!==key)t=dynamic;
    }
    if (t === undefined) return;
    const debut = brut.match(/^\s*/)[0], fin = brut.match(/\s*$/)[0];
    n.nodeValue = debut + t + fin;
  }
  function traduireElement(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute && el.getAttribute(a);
      if(v){const next=window.translateControl(normal(v));if(next!==normal(v))el.setAttribute(a,next);}
    }
  }
  function traduire(racine) {
    if ((racine.parentElement || racine).closest?.("#team-setup")) return;
    if (racine.nodeType === 3) return racine.parentElement?.closest("textarea,script,style") ? undefined : traduireTexte(racine);
    if (racine.nodeName === "TEXTAREA") return traduireElement(racine);
    if (racine.nodeType !== 1) return;
    if (racine.closest && racine.closest("script,style,textarea")) return;
    traduireElement(racine);
    const w = document.createTreeWalker(racine, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.id==="team-setup" ? NodeFilter.FILTER_REJECT : n.nodeType===3 && n.parentElement?.matches("textarea") ? NodeFilter.FILTER_REJECT : (n.nodeType === 1 && /^(SCRIPT|STYLE)$/.test(n.tagName))
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let n;
    while ((n = w.nextNode())) n.nodeType === 3 ? traduireTexte(n) : traduireElement(n);
  }
  traduire(document.body);
  document.title = dico[document.title] || document.title;
  // Les textes ajoutés plus tard qui reprennent une phrase connue sont traduits aussi.
  new MutationObserver((muts) => {
    for(const m of muts){
      if(m.type==="attributes")traduireElement(m.target);
      else for(const n of m.addedNodes)traduire(n);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes:true, attributeFilter:ATTRS });
  window.__traduire = traduire;
})();
