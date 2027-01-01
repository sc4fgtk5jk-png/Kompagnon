(() => {
  const panel = document.getElementById("section-succes");
  const field = id => document.getElementById("succes-"+id);
  const who = field("perso"), query = field("recherche"), cat = field("categorie"),
    type = field("type"), state = field("etat"), results = field("liste"), status = field("info");
  const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const key = () => "succes-v1/"+who.value;
  const en=localStorage.getItem("langue")==="en";
  const pageSize = 24;
  let catalog, loading, progress = {}, page = 0, target, request = 0, unavailable=false;
  function add(parent,tag,text,cls) {
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    n.textContent=text;
    parent.append(n);
    return n;
  }
  function load() {
    if(!loading) loading = new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="catalogue-succes.js";
      script.onerror=()=>{loading=null;reject(Error("Catalogue indisponible."))};
      script.onload=()=>{
        catalog=window.catalogueSucces;
        if(en && window.achievementEN){
          catalog=catalog.map(a=>{
            const tr=window.achievementEN[a.id];
            if(!tr)return a;
            const [nom,cat,desc,obj,dj]=tr;
            const labels=(rows,translated)=>rows.map(([name,id],i)=>[translated[i]||name,id]);
            return {...a,nom:nom||a.nom,cat:cat||a.cat,desc:desc||a.desc,
              obj:labels(a.obj,obj),dj:labels(a.dj,dj),
              original:[a.nom,a.desc,a.cat,...a.obj.map(x=>x[0]),...a.dj.map(x=>x[0])].join(" ")};
          });
        }
        for(const a of catalog) a.search=norm([a.original||"",a.nom,a.desc,a.cat,...a.obj.map(x=>x[0]),...a.dj.map(x=>x[0])].join(" "));
        for(const label of [...new Set(catalog.map(a=>a.cat))].sort((a,b)=>a.localeCompare(b,en?"en":"fr")))
          cat.add(new Option(label,label));
        resolve();
      };
      if(en && !window.achievementEN){
        const lang=document.createElement("script");
        lang.src="achievements-en.js";
        lang.onload=lang.onerror=()=>document.head.append(script);
        document.head.append(lang);
      }else document.head.append(script);
    });
    return loading;
  }
  function read() {
    const ids=JSON.parse(localStorage.getItem(key())??"[]");
    if(!Array.isArray(ids)||!ids.every(Number.isSafeInteger)) throw Error("Suivi illisible");
    return new Set(ids);
  }
  function quest(body,label,id,done) {
    const line=add(body,"details","","sc-quest");
    add(line,"summary",(done?"✓ ":"")+label);
    line.ontoggle=async()=>{
      if(!line.open || line.dataset.busy)return;
      line.dataset.busy="1";
      const text=add(line,"p","Lecture du guide…","aide");
      try {
        const q=await invoke("charger_quete",{id});
        const list=add(line,"ol","");
        for(const step of q.etapes) {
          const li=add(list,"li",(document.documentElement.lang==="en"&&step.nom_en)||step.nom||"Étape");
          for(const o of step.objectifs) add(li,"div",(document.documentElement.lang==="en"&&o.texte_en)||o.texte,"aide");
        }
        text.remove();
      } catch {
        text.textContent="Guide indisponible. Referme puis rouvre pour réessayer.";
        line.ontoggle=()=>{if(!line.open){text.remove();line.dataset.busy="";line.ontoggle=null;const holder=document.createDocumentFragment();quest(holder,label,id,done);line.replaceWith(holder)}};
      }
    };
  }
  function render() {
    if(!catalog || !who.value)return;
    const owner=who.value;
    let checked;
    try{checked=read()}catch{results.replaceChildren();status.textContent="Suivi illisible. Données conservées.";return}
    const completed=new Set(progress[owner]?.terminees||[]);
    const q=norm(query.value.trim());
    const matches=catalog.filter(a=>(!target || a.id===target) && (!q || a.search.includes(q)) &&
      (!cat.value || a.cat===cat.value) &&
      (!type.value || (type.value==="donjon"?a.dj.length:a.obj.some(x=>x[1]))) &&
      (!state.value || checked.has(a.id)===(state.value==="oui")));
    if(q)matches.sort((a,b)=>Number(norm(b.nom)===q)-Number(norm(a.nom)===q));
    const pages=Math.max(1,Math.ceil(matches.length/pageSize));
    page=Math.min(page,pages-1);
    field("avant").disabled=!page;
    field("apres").disabled=page+1>=pages;
    const done=catalog.filter(a=>checked.has(a.id));
    status.textContent=matches.length+(en?" results · Page ":" résultats · Page ")+(page+1)+"/"+pages+" · "+done.length+(en?" completed · ":" cochés · ")+done.reduce((s,a)=>s+a.pts,0)+" pts";
    field("aide").textContent=unavailable?"Guide indisponible. Les coches de succès restent manuelles.":"Suivi manuel par personnage. ✓ indique les quêtes terminées dans ton guide. Les conditions affichées peuvent être partielles.";
    results.replaceChildren();
    for(const a of matches.slice(page*pageSize,page*pageSize+pageSize)){
      const row=add(results,"article","","sc-row");
      row.dataset.id=a.id;
      const head=add(row,"div","","sc-head");
      if(Number.isSafeInteger(a.img)){
        const img=add(head,"img","");
        img.alt="";img.loading="lazy";img.referrerPolicy="no-referrer";
        img.onerror=()=>{img.hidden=true};
        img.src="https://api.dofusdb.fr/img/achievements/"+a.img+".png";
      }
      const title=add(head,"div","","sc-title");
      add(title,"strong",a.nom);
      add(title,"small",a.cat+(en?" · Level ":" · Niv. ")+a.lv+" · "+a.pts+(en&&a.pts===1?" pt":" pts")+(a.compte?(en?" · Account":" · Compte"):""));
      const label=add(head,"label","");
      const tick=add(label,"input","");
      tick.type="checkbox";tick.checked=checked.has(a.id);
      tick.setAttribute("aria-label",a.nom+" · "+owner);
      label.append(" Fait");
      tick.onchange=()=>{
        if(owner!==who.value)return;
        try{
          const ids=read();
          if(tick.checked)ids.add(a.id);else ids.delete(a.id);
          localStorage.setItem(key(),JSON.stringify([...ids]));
          const open=row.querySelector("details")?.open;
          render();
          const replacement=results.querySelector('[data-id="'+a.id+'"]');
          if(open && replacement?.querySelector("details"))replacement.querySelector("details").open=true;
          replacement?.querySelector("input").focus({preventScroll:true});
        }catch{tick.checked=!tick.checked;status.textContent="Enregistrement impossible."}
      };
      if(a.desc)add(row,"p",a.desc);
      for(const [nom,id] of a.dj){
        const b=add(row,"button",(en?"Dungeon · ":"Donjon · ")+nom,"bouton-texte");
        b.onclick=()=>{window.choisirOnglet("donjons");window.ouvrirRubrique("section-donjons");window.__donjons.ouvrir(id)};
      }
      if(a.obj.length){
        const body=add(row,"details","");
        const quests=a.obj.filter(x=>x[1]);
        add(body,"summary",quests.length?(en?"Guide quests · ":"Quêtes du guide · ")+quests.filter(x=>completed.has(x[1])).length+"/"+quests.length+(en?" completed":" terminées"):(en?"Objectives · ":"Objectifs · ")+a.obj.length);
        for(const [txt,id] of a.obj){
          if(id)quest(body,txt,id,completed.has(id));else add(body,"div",txt,"aide");
        }
        if(target)body.open=true;
      }
    }
    if(!matches.length)add(results,"p","Aucun succès trouvé. Essaie de retirer un filtre.");
  }
  async function refresh(){
    const seq=++request;
    try{
      await load();
      let next;
      try{next=await invoke("lire_progression")}catch{next=null}
      if(seq!==request)return;
      unavailable=!next;
      progress=next||{};
      const selected=who.value;
      const names=new Set([...(config.persos||[]).map(p=>p.nom).filter(Boolean),...Object.keys(progress)]);
      try{for(const k of Object.keys(localStorage))if(k.startsWith("succes-v1/"))names.add(k.slice(10))}catch{}
      if(!names.size)names.add("Sans perso");
      who.replaceChildren(...[...names].map(n=>new Option(en&&n==="Sans perso"?"No character":n,n)));
      if(names.has(selected))who.value=selected;
      render();
    }catch(e){status.textContent=e.message}
  }
  function reset(){
    query.value=cat.value=state.value=type.value="";
    target=null;page=0;
  }
  for(const control of [query,cat,type,state])control.oninput=()=>{target=null;page=0;render()};
  who.onchange=()=>{page=0;render()};
  field("reset").onclick=()=>{reset();render()};
  field("avant").onclick=()=>{page--;render()};
  field("apres").onclick=()=>{page++;render()};
  field("actualiser").onclick=refresh;
  window.voirSucces=id=>{
    reset();target=id;
    window.choisirOnglet("quetes");window.ouvrirRubrique("section-succes");
    refresh();
  };
  let visible=false;
  const observe=()=>{
    const active=document.body.dataset.onglet==="quetes" && !panel.classList.contains("outside-group");
    if(active && !visible)refresh();
    visible=active;
  };
  const observer=new MutationObserver(observe);
  observer.observe(panel,{attributes:true,attributeFilter:["class"]});
  observer.observe(document.body,{attributes:true,attributeFilter:["data-onglet"]});
  observe();
})();
