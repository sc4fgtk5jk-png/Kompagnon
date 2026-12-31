// Recherche locale à la demande. Les questions ne quittent pas la fenêtre.
(()=>{
 const get=id=>document.getElementById(id);
 const dialog=get('finder'), query=get('query'), out=get('matches');
 const text=(fr,en)=>document.documentElement.lang==='en'?en:fr;
 const clean=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
 const skip=new Set('a au aux avec battre boss conseils erreurs eviter fautes pieges roles mecanismes astuces ce cet cette chercher combat comment contre de des du dans donjon donjons est faut faire finir le la les l ma mon mecanique mes ou pour quelles quels quel quelle quete quetes qui strategie sur tuer un une vaincre voir the how to beat dungeon quest find defeat'.split(' '));
 let index,loading;
 function load(){
   if(!loading)loading=new Promise((resolve,reject)=>{
     const script=document.createElement('script');
     script.src='index-eclaireur.js';
     script.onload=()=>{
       const {dungeons,quests}=window.indexEclaireur;
       index=[...dungeons.map(([id,name,summary,traps,roles,errors])=>({id,name,summary,traps,roles,errors,dj:true})),...quests.map(([id,name,steps])=>({id,name,steps}))];
       for(const entry of index)entry.key=clean(entry.name);
       resolve();
     };
     script.onerror=()=>{loading=null;reject(Error())};
     document.head.append(script);
   });
   return loading;
 }
 function add(parent,tag,value){
   const el=document.createElement(tag);el.textContent=value;parent.append(el);return el;
 }
 function openDungeon(id){
   dialog.close();window.choisirOnglet('donjons');window.ouvrirRubrique('section-donjons');
   window.__donjons.ouvrir(id);
 }
 function link(parent,id,name){
   const b=add(parent,'button',name+' →');b.onclick=()=>openDungeon(id);
 }
 async function view(row){
   out.replaceChildren();
   const panel=add(out,'article','');panel.className='eclaireur';
   const back=add(panel,'button',text('← Résultats','← Results'));
   back.onclick=()=>{query.dispatchEvent(new Event('input'));query.focus()};
   add(panel,'h3',row.name);
   if(row.dj){
     add(panel,'p',row.summary||text('Pas de stratégie locale pour cette fiche.','No local strategy for this entry.'));
     for(const [title,content,intent] of [
       [text('Pièges et mécaniques','Traps and mechanics'),row.traps,/piege|mecan/],
       [text('Rôles dans l’équipe','Team roles'),row.roles,/role/],
       [text('Erreurs à éviter','Mistakes to avoid'),row.errors,/erreur|eviter|faute/]
     ])if(content){
       const d=add(panel,'details','');d.open=intent.test(clean(query.value));
       add(d,'summary',title);add(d,'p',content);
     }
     const qs=Object.entries(window.catalogueDonjons.liens[row.id]||{});
     link(panel,row.id,text('Fiche du donjon','Dungeon guide'));
     if(qs.length)add(panel,'b',text('Quêtes liées','Linked quests')+' · '+qs.length);
     for(const [id,q] of qs){
       const target=index.find(x=>!x.dj&&x.id===+id);
       if(target)add(panel,'button',q.nom).onclick=()=>view(target);
       else add(panel,'p',q.nom);
     }
   }else{
     add(panel,'p',row.steps+text(' étape(s) · DofusDB',' step(s) · DofusDB'));
     const progress=add(panel,'p',text('Lecture du suivi…','Reading progress…'));
     const links=index.filter(x=>x.dj&&window.catalogueDonjons.liens[x.id]?.[row.id]);
     if(links.length)add(panel,'b',text('Donjons liés · certains objectifs ont plusieurs lieux possibles','Linked dungeons · some objectives have several possible locations'));
     for(const x of links)link(panel,x.id,x.name);
     try{
       const data=await window.__TAURI__.core.invoke('lire_progression');
       progress.textContent=text('Suivi enregistré','Saved progress');
       const entries=Object.entries(data||{});
       if(!entries.length)add(progress,'span',text('Aucune progression enregistrée.','No progress recorded.'));
       for(const [name,state] of entries)add(progress,'span',name+' · '+(state.terminees?.includes(row.id)?text('Terminée','Completed'):state.quete?.id===row.id?text('Suivie','Tracked'):text('À vérifier','Check in game')));
     }catch{progress.textContent=text('Suivi indisponible','Progress unavailable')}
   }
   add(panel,'small',text('Sources locales · Tizécaille et DofusDB','Local sources · Tizécaille and DofusDB'));
   out.scrollTop=0;back.focus({preventScroll:true});
 }
 let serial=0;
 window.chercherFiches=async()=>{
   const ticket=++serial;
   const raw=clean(query.value);
   if(raw.length<3)return;
   const words=raw.split(' ').filter(w=>!skip.has(w));
   if(!words.length)return;
   try{await load()}catch{if(ticket===serial)add(out,'small',text('Index indisponible','Index unavailable'));return}
   if(ticket!==serial||!dialog.open)return;
   const score=x=>x.key===raw?100:(x.key.includes(words.join(' '))?10:0)+(x.dj===!/\b(quete|quest)\b/.test(raw)?5:0);
   const rows=index.filter(x=>words.every(w=>x.key.includes(w))).sort((a,b)=>score(b)-score(a)||a.name.length-b.name.length).slice(0,10);
   if(!rows.length)return;
   if(!out.children.length)out.replaceChildren();
   for(const row of rows){
     const b=add(out,'button',row.name);b.className='fiche-locale';
     add(b,'small',row.dj?text('Donjon','Dungeon'):text('Quête','Quest'));
     b.onclick=()=>view(row);
   }
 };
})();
