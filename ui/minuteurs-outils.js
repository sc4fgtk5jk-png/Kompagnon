// Outils communs des minuteurs (fenêtre principale, alerte, carnet PL).
(function () {
  // « 12h », « 1h30 », « 45min », « 45 », « 1:30 », « 1:30:00 », « 2j », « 90s » → secondes.
  // Un nombre seul = des minutes.
  function lireDuree(texte) {
    let t = String(texte || "").toLowerCase().replace(/\s+/g, "").replace(",", ".");
    if (!t) return NaN;
    if (/^\d+(:\d{1,2}){1,2}$/.test(t)) {
      const p = t.split(":").map(Number);
      if (p.slice(1).some((x) => x >= 60)) return NaN;
      return p.length === 2 ? p[0] * 3600 + p[1] * 60 : p[0] * 3600 + p[1] * 60 + p[2];
    }
    if (/^\d+(\.\d+)?$/.test(t)) return Math.round(parseFloat(t) * 60);
    const unites = { j: 86400, h: 3600, m: 60, min: 60, mn: 60, s: 1, sec: 1 };
    let total = 0;
    let reste = t;
    let derniere = null;
    const re = /^(\d+(?:\.\d+)?)(j|h|min|mn|m|sec|s)?/;
    while (reste) {
      const m = reste.match(re);
      if (!m) return NaN;
      let unite = m[2];
      // « 1h30 » : le nombre sans unité après les heures = des minutes.
      if (!unite) {
        if (derniere === "h") unite = "m";
        else if (derniere === "m" || derniere === "min" || derniere === "mn") unite = "s";
        else return NaN;
      }
      total += parseFloat(m[1]) * unites[unite];
      derniere = unite;
      reste = reste.slice(m[0].length);
    }
    return Math.round(total);
  }

  const deux = (n) => String(n).padStart(2, "0");

  // Temps restant lisible : « 11 h 58 », « 4:05 », « 2 j 3 h ».
  function formatReste(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const j = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (j > 0) return j + " j " + h + " h";
    if (h > 0) return h + " h " + deux(m);
    return m + ":" + deux(sec);
  }

  // Durée d'un réglage : « 12 h », « 1 h 30 », « 45 min », « 90 s ».
  function formatDuree(secondes) {
    const s = Math.max(0, Math.round(secondes));
    const j = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const morceaux = [];
    if (j) morceaux.push(j + " j");
    if (h) morceaux.push(h + " h" + (m && !j ? " " + deux(m) : ""));
    if (m && (j || !h)) morceaux.push(m + " min");
    if (sec && !j && !h) morceaux.push(sec + " s");
    return morceaux.join(" ") || "0 s";
  }

  // Chrono : « 12:34 » ou « 1:02:03 ».
  function formatChrono(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + ":" + deux(m) : String(m)) + ":" + deux(sec);
  }

  // Petit carillon (3 notes douces), sans fichier son.
  function carillon(volume = 0.25) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const debut = ctx.currentTime + 0.02;
      [[784, 0], [988, 0.18], [1319, 0.36]].forEach(([f, d]) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, debut + d);
        g.gain.exponentialRampToValueAtTime(volume, debut + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, debut + d + 0.9);
        o.connect(g).connect(ctx.destination);
        o.start(debut + d);
        o.stop(debut + d + 1);
      });
      setTimeout(() => ctx.close().catch(() => {}), 2000);
      window.__carillons = (window.__carillons || 0) + 1;
    } catch (_) {}
  }

  const ICONES = { enclos: "🐎", craft: "🔨", evenement: "📅", perso: "⏰", rappel: "🔔", donjon: "🏰" };
  const icone = (cat) => ICONES[cat] || "⏰";

  window.Minuteurs = { lireDuree, formatReste, formatDuree, formatChrono, carillon, icone };
})();
