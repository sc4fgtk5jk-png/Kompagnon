(()=>{
 const get=id=>document.getElementById(id);
 const map=get('carte-principale'), panel=map.closest('.panneau');
 const button=get('duo-toggle'), box=get('duo-suivi'), picker=get('duo-perso'), output=get('duo-steps');
 const t=(fr,en)=>document.documentElement.lang==='en'?en:fr;
 const invoke=(cmd,args)=>window.__TAURI__.core.invoke(cmd,args);
 let enabled=false,progress={},revision=0;
 try{enabled=localStorage.getItem('duo-carte')==='1'}catch{}
 const add=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;output.append(node);return node};
 async function show(){
   const token=++revision;
   map.__carte?.effacerObjectifDuo();
   const state=progress[picker.value];
   output.replaceChildren();
   if(!state?.quete)return;
   const heading=add('strong',state.quete.nom);
   const status=add('small',t('Chargement…','Loading…'));
   try{
     const q=await invoke('charger_quete',{id:state.quete.id});
     if(token!==revision)return;
     if(document.documentElement.lang==='en'&&q.nom_en)heading.textContent=q.nom_en;
     const i=state.etape||0,step=q.etapes[i];
     if(!step)throw Error();
     status.textContent=t('Étape ','Step ')+(i+1)+' / '+q.etapes.length+' · '+t(step.nom,step.nom_en||step.nom);
     const done=new Set(state.faits||[]);
     for(const o of step.objectifs){
       const row=add('div','');
       const label=document.createElement('span');
       label.textContent=(done.has(o.id)?'✓ ':'○ ')+t(o.texte,o.texte_en||o.texte);
       if(done.has(o.id))label.className='duo-done';
       row.append(label);
       if(!Number.isInteger(o.x)||!Number.isInteger(o.y)||o.positions?.length>1)continue;
       const b=document.createElement('button');
       b.type='button';b.textContent='['+o.x+', '+o.y+']';
       b.title=t('Centrer la carte','Center map');
       b.onclick=()=>{
         const api=map.__carte;
         if(!api)return;
         api.centrerObjectif(o.x,o.y,o.monde);
         panel.scrollIntoView({block:'nearest'});
       };
       row.append(b);
     }
   }catch{if(token===revision)status.textContent=t('Étape indisponible. Réessaie avec Actualiser.','Step unavailable. Try Refresh.')}
 }
 async function refresh(){
   const token=++revision;
   map.__carte?.effacerObjectifDuo();
   output.replaceChildren();picker.disabled=true;
   try{
     const data=await invoke('lire_progression');
     if(token!==revision)return;
     progress=data||{};
     const previous=picker.value;
     const names=Object.keys(progress).filter(n=>progress[n]?.quete?.id);
     picker.replaceChildren(...names.map(n=>new Option(n,n)));
     picker.disabled=!names.length;
     picker.hidden=!names.length;
     if(!names.length){add('small',t('Suis une quête dans le guide, puis clique sur Actualiser.','Track a quest in the guide, then click Refresh.'));return}
     if(names.includes(previous))picker.value=previous;
     show();
   }catch{if(token===revision)add('small',t('Suivi indisponible.','Progress unavailable.'))}
 }
 function sync(){
   const tab=document.body.dataset.onglet;
   const allowed=['quetes','donjons','outils'].includes(tab)&&!document.body.classList.contains('ancienne-interface');
   const active=allowed&&enabled;
   button.hidden=!allowed;
   button.setAttribute('aria-pressed',String(active));
   button.textContent=active?t('Masquer la carte','Hide map'):t('+ Carte','+ Map');
   document.body.classList.toggle('duo',active);
   panel.hidden=tab!=='carte'&&!active;
   const visible=active&&tab==='quetes'&&document.querySelector('#groups [aria-pressed=true]')?.dataset.group==='quetes';
   if(visible===!box.hidden)return;
   box.hidden=!visible;
   if(visible)refresh();else{revision++;map.__carte?.effacerObjectifDuo()}
 }
 button.onclick=()=>{
   enabled=!enabled;
   try{localStorage.setItem('duo-carte',enabled?'1':'0')}catch{}
   sync();
 };
 picker.onchange=show;
 get('duo-refresh').onclick=refresh;
 document.addEventListener('rubrique-visible',sync);
 new MutationObserver(sync).observe(get('groups'),{childList:true});
 sync();
})();
