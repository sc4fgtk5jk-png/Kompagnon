// Lecture à la demande. Seuls des libellés fixes, dates et compteurs entrent dans la copie.
(() => {
  const el=k=>document.getElementById("profil-"+k);
  const read=cmd=>window.__TAURI__.core.invoke(cmd).catch(()=>null);
  const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):"indisponible";
  const version=v=>typeof v==="string" && /^\d+\.\d+\.\d+$/.test(v)?v:"indisponible";
  const events=new Map([
    ["aucune","aucune version proposée"],["disponible","nouvelle version détectée"],
    ["erreur","vérification impossible"],["installee","installation réussie"],
    ["echec","échec de l’installation"],["retour","retour à la version précédente"],
    ["retour_echec","échec du retour"],["inconnue","téléchargement sans résultat connu"]
  ]);
  function event(e){
    if(!events.has(e?.code))return "aucun résultat connu";
    const date=typeof e.date==="string" && /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(e.date)? " · "+e.date:"";
    return events.get(e.code)+date;
  }
  let reading=false;
  async function diagnostic(){
    if(reading)return;
    reading=true;
    el("refresh").disabled=el("copy").disabled=true;
    el("feedback").textContent="Lecture locale…";
    el("bilan").replaceChildren();
    try{
      const [r,safe,data,db]=await Promise.all(["profil_bilan","mode_sur","donnees_etat","etat_donnees"].map(read));
      const rows=[];
      const row=(title,desc,warn=false)=>rows.push({title,desc,warn});
      const hist=r?.historique;
      row("Kompagnon",version(r?.version));
      row("Dernière vérification",event(hist?.verification),hist?.verification?.code==="erreur");
      row("Dernière installation",event(hist?.installation),["echec","retour_echec","inconnue"].includes(hist?.installation?.code));
      if(majEnCours || minuterieMajAuto || majProposee)
        row("Mise à jour",majEnCours?"installation en cours":minuterieMajAuto?"installation prévue":"version proposée");
      if(r){
        row("Fichiers personnels","Lisibles • "+count(r.normaux)+" · Secours utilisés • "+count(r.secours)+" · Erreurs • "+count(r.erreurs),r.erreurs>0||r.secours>0);
        row("Copies avant mise à jour",count(r.copies),r.copies==null);
      }else row("Sauvegardes","lecture indisponible",true);
      const incidents=safe?.incidents;
      const disabled=Array.isArray(incidents)?incidents.filter(i=>i?.coupee===true).length:null;
      row("Mode sûr",disabled==null?"indisponible":disabled===0?"aucune fonction suspendue":"Fonctions suspendues • "+disabled,disabled!==0);
      row("Données de jeu",data?[(data.version?"paquet externe":"données intégrées"),
        data.en_attente?"nouveau paquet en attente":"",data.erreur?"dernière vérification en erreur":""].filter(Boolean).join(" · "):"indisponibles",!data||!!data.erreur);
      row("DofusDB",!db?"état indisponible":db.secours?"cache de secours utilisé":"aucun recours au cache signalé",!db||!!db.secours);
      for(const {title,desc,warn} of rows){
        const line=document.createElement("div"),name=document.createElement("strong");
        name.textContent=title+" • ";
        if(warn)line.className="diag-attention";
        line.append(name,desc);
        el("bilan").append(line);
      }
      el("feedback").textContent=rows.some(x=>x.warn)?"Certains points sont à vérifier.":"Résumé actualisé.";
      el("copy").disabled=false;
    }catch{el("feedback").textContent="Diagnostic indisponible. Réessaie dans un instant.";}
    finally{reading=false;el("refresh").disabled=false;}
  }
  el("diag").ontoggle=()=>{if(el("diag").open)diagnostic();};
  el("refresh").onclick=diagnostic;
  el("copy").onclick=async()=>{
    const texte=Array.from(el("bilan").children,n=>n.textContent).join("\n");
    if(!texte||reading)return;
    try{await window.__TAURI__.core.invoke("copier",{texte});el("feedback").textContent="Résumé copié.";}
    catch{el("feedback").textContent="Copie impossible. Sélectionne le résumé.";}
  };
  function jump(key,target){
    const sec=document.getElementById("section-"+key);
    window.choisirOnglet(sec.closest("[data-panneau]").dataset.panneau);
    window.ouvrirRubrique(sec.id);
    if(target?.tagName==="DETAILS")target.open=true;
    const dest=target||sec;
    dest.scrollIntoView({block:"start"});
    dest.querySelector("summary,h2,button")?.focus({preventScroll:true});
  }
  el("open-diag").onclick=()=>{
    const panel=el("diag");
    if(panel.open)diagnostic();
    jump("depannage",panel);
  };
  el("combat").onclick=()=>jump("combat",document.getElementById("etat-switch").closest("details"));
  el("map").onclick=()=>jump("carte");
  el("updates").onclick=()=>jump("maj");
})();
