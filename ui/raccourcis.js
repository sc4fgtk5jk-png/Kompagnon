// Capture d'un raccourci clavier dans une case : on appuie sur la touche, la case l'enregistre.
//
// On se base sur la touche réelle de TON clavier (AZERTY compris) : Windows donne un
// code de touche selon la disposition du clavier, qu'on traduit dans le nom que
// l'appli sait enregistrer. Exemple : la touche ² d'un clavier AZERTY.

const TOUCHES_SEULES = ["Control", "Alt", "Shift", "Meta", "AltGraph"];

// Code de touche Windows → nom compris par l'appli.
const NOMS = {
  8: "Backspace", 9: "Tab", 13: "Enter", 19: "Pause", 20: "CapsLock", 32: "Space",
  33: "PageUp", 34: "PageDown", 35: "End", 36: "Home",
  37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown",
  44: "PrintScreen", 45: "Insert", 46: "Delete",
  106: "NumpadMultiply", 107: "NumpadAdd", 109: "NumpadSubtract", 110: "NumpadDecimal", 111: "NumpadDivide",
  144: "NumLock", 145: "ScrollLock",
  186: "Semicolon", 187: "Equal", 188: "Comma", 189: "Minus", 190: "Period", 191: "Slash",
  192: "Backquote", 219: "BracketLeft", 220: "Backslash", 221: "BracketRight", 222: "Quote",
};

function nomDeTouche(keyCode) {
  if (keyCode >= 65 && keyCode <= 90) return "Key" + String.fromCharCode(keyCode);
  if (keyCode >= 48 && keyCode <= 57) return "Digit" + (keyCode - 48);
  if (keyCode >= 96 && keyCode <= 105) return "Numpad" + (keyCode - 96);
  if (keyCode >= 112 && keyCode <= 135) return "F" + (keyCode - 111);
  return NOMS[keyCode] || null;
}

// Ce qui s'affiche dans la case (« ² » plutôt que « Quote »), gardé sur ce PC.
function lireLibelles() {
  try { return JSON.parse(localStorage.getItem("libelles-touches") || "{}"); } catch { return {}; }
}
function noterLibelle(valeur, libelle) {
  try {
    const l = lireLibelles();
    l[valeur] = libelle;
    localStorage.setItem("libelles-touches", JSON.stringify(l));
  } catch {}
}

function afficherRaccourci(texte) {
  if (!texte) return "";
  const libelle = lireLibelles()[texte];
  if (libelle) return libelle;
  return texte
    .split("+")
    .map((p) => p.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad/, "Pavé ").replace(/^Space$/, "Espace"))
    .join(" + ");
}

function libelleDeTouche(e, nom) {
  if (/^F\d+$/.test(nom) || nom.startsWith("Numpad") || nom.startsWith("Arrow")) return afficherRaccourci(nom);
  if (e.key && e.key.length === 1 && e.key !== " ") return e.key.toUpperCase();
  return afficherRaccourci(nom);
}

// Les demandes « pause / reprise des raccourcis » partent dans l'ordre, une par une.
let fileRaccourcis = Promise.resolve();
function enFile(commande) {
  fileRaccourcis = fileRaccourcis.then(() => window.__TAURI__.core.invoke(commande)).catch((e) => {
    if (commande === "reprendre_raccourcis" && typeof message === "function") message(e, "erreur");
  });
}

// La case en train d'attendre une touche (une seule à la fois).
let caseEnCapture = null;

// Une touche déjà utilisée comme raccourci peut être captée par l'organiseur avant la case :
// l'appli nous la renvoie alors ici.
window.__TAURI__.event.listen("touche-capturee", (e) => {
  if (caseEnCapture) caseEnCapture(e.payload, afficherRaccourci(e.payload));
}).catch(() => {});

function brancherCaseRaccourci(input, valeurInitiale, auChangement) {
  input.dataset.valeur = valeurInitiale || "";
  input.value = afficherRaccourci(input.dataset.valeur) || "—";

  function terminer(valeur, libelle) {
    input.dataset.valeur = valeur;
    if (valeur && libelle) noterLibelle(valeur, libelle);
    caseEnCapture = null;
    input.blur(); // relance les raccourcis avant que la liste soit redessinée
    auChangement(valeur);
  }

  input.addEventListener("focus", () => {
    input.classList.add("capture");
    input.value = "Appuie sur une touche…";
    caseEnCapture = terminer;
    // Sinon, une touche déjà utilisée (comme F2) serait captée par l'organiseur lui-même.
    enFile("suspendre_raccourcis");
  });
  input.addEventListener("blur", () => {
    input.classList.remove("capture");
    input.value = afficherRaccourci(input.dataset.valeur) || "—";
    if (caseEnCapture === terminer) caseEnCapture = null;
    enFile("reprendre_raccourcis");
  });
  input.addEventListener("keydown", (e) => {
    e.preventDefault();
    if (TOUCHES_SEULES.includes(e.key)) return; // on attend la vraie touche
    if (e.key === "Escape") {
      input.blur();
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      terminer("", "");
      return;
    }
    const nom = nomDeTouche(e.keyCode);
    if (!nom) {
      input.value = "Touche non prise en charge";
      return;
    }
    const morceaux = [];
    const libelles = [];
    if (e.ctrlKey) { morceaux.push("Ctrl"); libelles.push("Ctrl"); }
    if (e.altKey) { morceaux.push("Alt"); libelles.push("Alt"); }
    if (e.shiftKey) { morceaux.push("Shift"); libelles.push("Maj"); }
    if (e.metaKey) { morceaux.push("Super"); libelles.push("Win"); }
    morceaux.push(nom);
    libelles.push(libelleDeTouche(e, nom));
    terminer(morceaux.join("+"), libelles.join(" + "));
  });
}
