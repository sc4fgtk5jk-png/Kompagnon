(()=>{
 const en=localStorage.getItem('langue')==='en',t=(fr,uk)=>en?uk:fr;
 const profile=()=>localStorage.getItem('metier-serveur')||'Par défaut';
 const key=()=> 'panier-v1/'+profile();
 const integer=n=>Number.isSafeInteger(n)&&n>0;
 const valid=rows=>Array.isArray(rows)&&rows.length<=1500&&rows.every(x=>x&&Number.isSafeInteger(x.id)&&x.id>=0&&typeof x.nom==='string'&&x.nom.trim()&&x.nom.length<=256&&integer(x.quantite)&&x.quantite<=99999999);
 const read=(k,fallback)=>JSON.parse(localStorage.getItem(k)||JSON.stringify(fallback));
 const load=()=>{const rows=read(key(),[]);if(!valid(rows))throw Error();return rows};
 const el=(tag,txt='',cls='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=txt;return e};
 const button=(txt,fn)=>{const b=el('button',txt);b.type='button';b.onclick=fn;return b};
 const image=(node,id)=>{
   const icon=window.iconesObjets?.[id];
   if(!integer(icon))return;
   const img=el('img','','objet-visuel');
   Object.assign(img,{alt:'',width:28,height:28,loading:'lazy',decoding:'async',referrerPolicy:'no-referrer'});
   img.onerror=()=>img.remove();
   img.src='https://api.dofusdu.de/dofus3/v1/img/item/'+icon+'-64.png';
   node.prepend(img);
 };
 const dialog=el('dialog');dialog.id='courses';dialog.setAttribute('aria-labelledby','courses-title');
 const open=button('',()=>{render();dialog.showModal()});open.id='ouvrir-courses';
 document.getElementById('find-feature').after(open);
 document.body.append(dialog);
 const badge=()=>{try{open.textContent=t('Panier','Basket')+' · '+load().length}catch{open.textContent=t('Panier !','Basket !')}};
 const error=()=>window.message?.(t('Panier non modifié. Vérifie le stockage et les quantités.','Basket unchanged. Check storage and quantities.'),'erreur');
 function save(rows){
   if(!valid(rows))throw Error();
   localStorage.setItem(key(),JSON.stringify(rows));badge();
 }
 function add(items,factor=1){
   try{
     if(!integer(factor)||!items.length)throw Error();
     const rows=load();
     for(const i of items){
       const x={id:i.id??0,nom:gameText.original(i.id,i.nom),quantite:i.quantite*factor};
       if(!valid([x]))throw Error();
       const found=rows.find(y=>x.id&&y.id?x.id===y.id:x.nom.toLowerCase()===y.nom.toLowerCase());
       if(found){found.quantite+=x.quantite;found.id ||= x.id}
       else rows.push(x);
     }
     save(rows);
     window.message?.(t('Panier mis à jour','Basket updated')+' · '+rows.length);
     return true;
   }catch{error();return false}
 }
 function action(items,factor=1,label=t('+ Panier','+ Basket')){
   const b=button(label,()=>add(items,factor));b.className='ajout-commun';return b;
 }
 function render(){
   const head=el('div','','courses-actions'), title=el('strong',t('Panier commun','Shared basket'));
   title.id='courses-title';head.append(title,button(t('Fermer','Close'),()=>dialog.close()));
   dialog.replaceChildren(head);
   try{
     const rows=load(),name=profile();
     dialog.append(el('small',t('Profil métier · ','Profession profile · ')+name));
     if(!rows.length){dialog.append(el('p',t('Ajoute des ressources depuis les métiers, les calculateurs, les butins, les clés ou l’Almanax.','Add resources from professions, calculators, loot, keys or the Almanax.')));return}
     const stock=read('metier-stock/'+name,{}),prices=read('metier-prix-v1'+(name==='Par défaut'?'':'/'+name),{});
     const list=el('div','','courses-list'), totals=el('p'), actions=el('div','','courses-actions');
     const copy=button(t('Copier les achats','Copy shopping list'),async()=>{
       try{await window.__TAURI__.core.invoke('copier',{texte:shopping.join('\n')});copy.textContent=t('Liste copiée','Copied')}
       catch{copy.textContent=t('Copie impossible','Copy failed')}
     });
     const clear=button(t('Vider','Clear'),()=>{
       if(confirm(t('Vider le panier de ce profil ?','Clear this profile’s basket?')))commit([]);
     });
     function commit(next){try{save(next);render()}catch{error()}}
     const shopping=[];
     const labels=[];
     for(const [index,x] of rows.entries()){
       const line=el('div','','course'),label=el('div'),q=el('input');
       const status=el('small');labels.push(status);label.append(el('b',gameText.item(x.id,x.nom)),status);
       image(label,x.id);
       Object.assign(q,{type:'number',min:'1',max:'99999999',step:'1',value:String(x.quantite)});
       q.setAttribute('aria-label',t('Quantité totale de ','Total quantity of ')+gameText.item(x.id,x.nom));
       q.onchange=()=>{
         if(!integer(q.valueAsNumber)||!q.validity.valid){q.value=rows[index].quantite;return}
         const next=rows.slice();next[index]={...x,quantite:q.valueAsNumber};
         try{save(next);rows[index]=next[index];update()}catch{q.value=x.quantite;error()}
       };
       const remove=button('×',()=>commit(rows.filter((_,i)=>i!==index)));
       remove.setAttribute('aria-label',t('Retirer ','Remove ')+gameText.item(x.id,x.nom));
       line.append(label,q,remove);list.append(line);
     }
     function update(){
       shopping.length=0;
       let cost=0,unknown=0;
       for(const [index,x] of rows.entries()){
       const have=integer(stock[x.id])?stock[x.id]:0,need=Math.max(0,x.quantite-have);
       labels[index].textContent=t('Stock ','Stock ')+have+t(' · À acheter ',' · Buy ')+need;
       if(need){
         shopping.push(need+' × '+gameText.item(x.id,x.nom));
         if(Number.isSafeInteger(prices[x.id])&&prices[x.id]>=0)cost+=need*prices[x.id];else unknown++;
       }
     }
     totals.textContent=shopping.length&&unknown===shopping.length?shopping.length+t(' référence(s) à acheter · Prix non renseignés',' item(s) to buy · No prices entered'):!shopping.length?t('Stock suffisant','Stock sufficient'):shopping.length+t(' référence(s) à acheter · ',' item(s) to buy · ')+(Number.isSafeInteger(cost)?cost.toLocaleString(en?'en-GB':'fr-FR')+' K':'—')+(unknown?t(' connus · Prix manquants ',' known · Missing prices ')+unknown:'');
     copy.disabled=!shopping.length;copy.textContent=t('Copier les achats','Copy shopping list');
     }
     update();actions.append(clear,copy);
     dialog.append(el('p',t('Modifie les quantités totales. Le stock et les prix saisis dans les métiers sont appliqués une seule fois.','Edit totals. Saved profession stock and prices are applied once.')),list,totals,actions);
   }catch{dialog.append(el('p',t('Panier indisponible. Données conservées.','Basket unavailable. Data preserved.')))}
 }
 function week(days,container){
   const lines=[...container.querySelectorAll('.alma-jour')];
   const bar=el('div','','semaine-actions'),n=el('select'),info=el('small');
   for(let i=1;i<=8;i++)n.add(new Option(i+t(' perso',' character')+(i>1?'s':''),i));
   n.setAttribute('aria-label',t('Nombre de personnages','Character count'));
   const selected=()=>days.filter((_,i)=>checks[i].checked);
   const item=a=>({id:a.item_id,nom:a.offrande,quantite:a.quantite});
   const send=button('',()=>add(selected().map(item),+n.value));
   send.className='ajout-commun';
   const checks=lines.map((l,i)=>{
     const c=el('input');c.type='checkbox';c.checked=true;c.setAttribute('aria-label',days[i].date+' · '+gameText.item(days[i].item_id,days[i].offrande));
     l.prepend(c);c.onchange=update;return c;
   });
   function update(){
     const count=selected().length;
     send.disabled=!count;send.textContent=t('+ Panier · ','+ Basket · ')+count+t(' j',' d');
     info.textContent=days.length+'/7 '+t('jours disponibles','days available')+' · '+selected().reduce((s,a)=>s+a.quantite,0)*n.value+t(' objets',' items');
     lines.forEach((l,i)=>{l.querySelector('.alma-offrande').textContent=days[i].quantite*n.value+' × '+gameText.item(days[i].item_id,days[i].offrande)});
   }
   n.onchange=update;
   n.value=String(Math.min(8,Math.max(1,Number(sessionStorage.getItem('alma-equipe'))||1)));
   n.addEventListener('change',()=>sessionStorage.setItem('alma-equipe',n.value));
   bar.append(n,button(t('Tout / aucun','All / none'),()=>{const all=checks.every(c=>c.checked);checks.forEach(c=>c.checked=!all);update()}),send,info);
   container.before(bar);update();
   return ()=>selected().map(a=>({...a,quantite:a.quantite*n.value}));
 }
 window.panierCommun={image,action,week,valid,badge,add};
 badge();
})();
