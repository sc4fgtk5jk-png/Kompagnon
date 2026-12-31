(() => {
  const key = "bilan-v1";
  const get = id => document.getElementById("bilan-"+id);
  const fields = ["jour","activite","perso","minutes","gains","frais"];
  const kinds = ["Donjon","Farm","PL","Métiers","Quêtes","Commerce","Autre"];
  const integer = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
  function day(d=new Date()) {
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
  }
  function valid(r) {
    return r && typeof r.jour==="string" && /^\d{4}-\d{2}-\d{2}$/.test(r.jour) &&
      day(new Date(r.jour+"T12:00:00"))===r.jour && kinds.includes(r.activite) &&
      typeof r.perso==="string" && r.perso.trim()===r.perso && r.perso.length<=64 && !r.perso.includes("<") &&
      integer(r.minutes,1,1440) && integer(r.gains,0,99999999999) && integer(r.frais,0,99999999999);
  }
  window.bilanValide = data => Array.isArray(data) && data.length<=10000 && data.every(valid);
  const form=get("form"), notice=get("message");
  const amount = n => n.toLocaleString("fr-FR")+" k";
  const duration = n => Math.floor(n/60)+" h "+String(n%60).padStart(2,"0");
  const add=(parent,tag,text,cls)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    node.textContent=text;
    parent.append(node);
    return node;
  };
  let data=[],raw=null,editing=null,limit=15,summary="";
  const filters=["periode","filtre","personnage"];
  for(const k of kinds){
    get("activite").add(new Option(k,k));
    get("filtre").add(new Option(k,k));
  }
  function reset(){
    form.reset();
    get("jour").max=get("jour").value=day();
    editing=null;
    get("valider").textContent="Ajouter la session";
    get("annuler").hidden=true;
  }
  function commit(next){
    try{
      if(!window.bilanValide(next))throw Error("Vérifie les champs et la limite de 10 000 sessions.");
      if(localStorage.getItem(key)!==raw)throw Error("Le bilan a changé. Rouvre la fenêtre avant de continuer.");
      const json=JSON.stringify(next);
      localStorage.setItem(key,json);
      raw=json;
      data=next;
      return true;
    } catch(e){notice.textContent="Aucune modification enregistrée. "+e.message;return false}
  }
  function paint(){
    const filter=get("personnage"),last=filter.value;
    const people=[...new Set(data.map(r=>r.perso))].sort((a,b)=>a.localeCompare(b,"fr"));
    filter.replaceChildren(new Option("Toute l’équipe",""),...people.map(p=>new Option(p||"Sans nom","@"+p)));
    if(people.includes(last.slice(1)))filter.value=last;
    const days=Number(get("periode").value);
    const start=new Date();
    start.setDate(start.getDate()-days+1);
    const lo=days?day(start):"",hi=day();
    const rows=data.filter(r=>(!days || (r.jour>=lo && r.jour<=hi)) &&
      (!get("filtre").value || r.activite===get("filtre").value) && (!filter.value || "@"+r.perso===filter.value))
      .reverse().sort((a,b)=>b.jour.localeCompare(a.jour));
    const sum=k=>rows.reduce((s,r)=>s+r[k],0);
    const minutes=sum("minutes"),gains=sum("gains"),fees=sum("frais"),net=gains-fees;
    const rate=minutes?amount(Math.round(net*60/minutes)):"—";
    const metrics=get("stats");
    metrics.replaceChildren();
    const labels=[["Encaissé",amount(gains)],["Dépensé",amount(fees)],["Net",amount(net)],["Net / heure",rate]];
    for(const [label,value] of labels){
      const card=add(metrics,"div","");
      add(card,"small",label);
      add(card,"strong",value);
    }
    metrics.classList.toggle("perte",net<0);
    get("total").textContent=rows.length+" session"+(rows.length===1?"":"s")+" · "+duration(minutes);
    summary=[filters.map(k=>get(k).selectedOptions[0].textContent).join(" · "),get("total").textContent,...labels.map(a=>a.join("  "))].join("\n");
    get("copier").disabled=!rows.length;
    const breakdown=get("activites");
    breakdown.replaceChildren();
    const groups=new Map();
    for(const r of rows){
      const g=groups.get(r.activite)||{name:r.activite,time:0,profit:0};
      g.time+=r.minutes;
      g.profit+=r.gains-r.frais;
      groups.set(r.activite,g);
    }
    get("comparatif").hidden=groups.size<2;
    for(const g of [...groups.values()].sort((a,b)=>b.profit/b.time-a.profit/a.time)){
      const line=add(breakdown,"div","","bil-row");
      add(line,"b",g.name);
      add(line,"span",duration(g.time)+" · "+amount(g.profit)+" nets");
      add(line,"strong",amount(Math.round(g.profit*60/g.time))+"/h",g.profit<0?"bil-neg":"bil-pos");
    }
    const list=get("liste");
    list.replaceChildren();
    if(!rows.length)add(list,"p",data.length?"Aucune session pour ces filtres.":"Ajoute ta première session pour voir son bilan.","aide");
    get("suite").hidden=rows.length<=limit;
    for(const row of rows.slice(0,limit)){
      const line=add(list,"div","","bil-row");
      const info=add(line,"div","");
      add(info,"b",[row.activite,row.perso].filter(Boolean).join(" · "));
      add(info,"small",row.jour.split("-").reverse().join("/")+" · "+duration(row.minutes));
      const money=add(line,"div","");
      add(money,"b",amount(row.gains-row.frais),row.gains<row.frais?"bil-neg":"bil-pos");
      add(money,"small","+"+amount(row.gains)+" / −"+amount(row.frais));
      const actions=add(line,"div","","bil-actions");
      const edit=add(actions,"button","Modifier","bouton-texte");
      edit.disabled=!!editing;
      edit.onclick=()=>{
        if((get("perso").value || get("minutes").value || +get("gains").value || +get("frais").value) &&
            !confirm("Remplacer la saisie en cours par cette session ?"))return;
        editing=row;
        for(const k of fields)get(k).value=row[k];
        get("valider").textContent="Enregistrer la correction";
        get("annuler").hidden=false;
        notice.textContent="Correction en cours";
        paint();
        form.scrollIntoView({block:"center"});
        get("gains").focus({preventScroll:true});
      };
      const remove=add(actions,"button","Supprimer","lien");
      remove.disabled=!!editing;
      remove.onclick=()=>{
        if(confirm("Supprimer cette session de "+row.activite+" du "+row.jour+" ?") && commit(data.filter(r=>r!==row))){
          notice.textContent="Session supprimée.";paint();
        }
      };
    }
  }
  form.onsubmit=e=>{
    e.preventDefault();
    const item=Object.fromEntries(fields.map(k=>[k,get(k).type==="number"?get(k).valueAsNumber:get(k).value.trim()]));
    if(!valid(item)||item.jour>day()){notice.textContent="Vérifie la date, la durée et les montants entiers.";return}
    if(!commit(editing?data.map(r=>r===editing?item:r):[...data,item]))return;
    notice.textContent=editing?"Session corrigée.":"Session ajoutée.";
    reset();
    for(const k of filters)get(k).selectedIndex=0;
    limit=15;
    paint();
  };
  get("annuler").onclick=()=>{reset();notice.textContent="";paint()};
  get("suite").onclick=()=>{limit+=15;paint()};
  get("copier").onclick=async()=>{
    try{await invoke("copier",{texte:summary});notice.textContent="Bilan copié."}
    catch{notice.textContent="Copie impossible."}
  };
  for(const k of filters)get(k).onchange=()=>{limit=15;paint()};
  get("perso").onfocus=()=>{
    const names=new Set([...(config.persos||[]).map(p=>p.nom),...data.map(r=>r.perso)]);
    get("noms").replaceChildren(...[...names].filter(Boolean).map(n=>new Option(n,n)));
  };
  form.onfocusin=()=>{get("jour").max=day()};
  reset();
  try{
    raw=localStorage.getItem(key);
    const rows=JSON.parse(raw??"[]");
    if(!window.bilanValide(rows))throw Error();
    data=rows;
    paint();
  }catch{
    get("valider").disabled=true;
    notice.textContent="Bilan illisible. Les données existantes sont conservées.";
  }
})();
