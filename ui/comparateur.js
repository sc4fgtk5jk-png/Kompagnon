(() => {
  const root=document.querySelector('#equip78'), en=localStorage.getItem('langue')==='en';
  const t=(fr,eng)=>en?eng:fr, key='equipements-v1';
  const slots=new Map();
  for(const [group,types] of Object.entries({
    Arme:'Arc|Arme magique|Baguette|Bâton|Dague|Épée|Faux|Hache|Lance|Marteau|Outil|Pelle|Pioche',
    Familier:'Dragodinde|Familier|Montilier|Muldo|Volkorne',Dofus:'Dofus|Trophée|Prysmaradite'
  })) for(const type of types.split('|')) slots.set(type,group);
  for(const type of ['Amulette','Anneau','Bottes','Bouclier','Cape','Ceinture','Chapeau']) slots.set(type,type);
  const limit=g=>g==='Anneau'?2:g==='Dofus'?6:1;
  const label=x=>typeof x==='string' && x.length>0 && x.length<=180;
  const stat=x=>Number.isSafeInteger(x)&&Math.abs(x)<=100000;
  const linesOk=a=>Array.isArray(a)&&a.length<=80&&a.every(r=>Array.isArray(r)&&r.length===3&&label(r[0])&&stat(r[1])&&stat(r[2])&&r[1]<=r[2]);
  const valid=a=>Array.isArray(a)&&a.length<=16&&a.every(i=>i&&Number.isSafeInteger(i.id)&&i.id>0&&label(i.name)&&slots.has(i.type)
    &&a.filter(j=>j?.id===i.id).length===1&&a.filter(j=>slots.get(j?.type)===slots.get(i.type)).length<=limit(slots.get(i.type))
    &&linesOk(i.lines)&&(!i.set||(Number.isSafeInteger(i.set.id)&&label(i.set.name)&&Array.isArray(i.set.tiers)&&i.set.tiers.length<=17&&i.set.tiers.every(linesOk))));
  window.comparatifValide=v=>!!v&&valid(v.A)&&valid(v.B)&&typeof v.low==='boolean'&&typeof v.diff==='boolean';
  let state={A:[],B:[],low:false,diff:false};
  try {const v=JSON.parse(localStorage.getItem(key));if(window.comparatifValide(v))state=v;}catch{}
  function lines(effects){
    return (effects||[]).filter(e=>e.type?.name&&!e.type.is_active&&!e.type.is_meta&&!(e.ignore_int_min&&e.ignore_int_max)).map(e=>{
      const a=e.ignore_int_min?e.int_maximum:e.int_minimum,b=e.ignore_int_max?a:e.int_maximum;
      return [e.type.name,Math.min(a,b),Math.max(a,b)];
    });
  }
  function normalize({item,set}){
    if(item.parent_set?.id>0&&set?.ankama_id!==item.parent_set.id)throw Error();
    return {id:item.ankama_id,type:item.type.name,name:item.name,lines:lines(item.effects),
      set:set?{id:set.ankama_id,name:set.name,tiers:Array.from({length:17},(_,n)=>lines(set.effects[n]))}:null};
  }
  function node(parent,tag,text='',cls=''){
    const el=document.createElement(tag);el.className=cls;el.textContent=text;parent.append(el);return el;
  }
  const button=(p,name,fn)=>{const b=node(p,'button',name);b.type='button';b.onclick=fn;return b;};
  const form=node(root,'form','','eqRow'),query=node(form,'input');
  query.placeholder=t('Nom en français · ex. Strigide','Item name · e.g. Treadfast');
  query.maxLength=100;query.minLength=2;query.required=true;query.setAttribute('aria-label',query.placeholder);
  node(form,'button',t('Rechercher','Search')).type='submit';
  const msg=node(root,'div');msg.setAttribute('role','status');
  const results=node(root,'div','','eqResults'),bar=node(root,'div','','eqRow');
  const copy=button(bar,'A → B',()=>{
    if(!state.B.length||confirm(t('Remplacer B par une copie de A ?','Overwrite B with A?'))) save({B:state.A.slice()});
  });
  copy.title=t('Copier A dans B','Copy A to B');
  button(bar,'A ⇄ B',()=>save({A:state.B,B:state.A})).title=t('Inverser','Swap');
  for(const [id,title] of [['low',t('Jets minimums','Minimum rolls')],['diff',t('Écarts seuls','Changes only')]]){
    const l=node(bar,'label'),c=node(l,'input');c.type='checkbox';c.checked=state[id];l.append(title);
    c.onchange=()=>{save({[id]:c.checked});c.checked=state[id];};
  }
  const builds=node(root,'div','','eqBuilds'),table=node(root,'table');
  node(root,'small',t('DofusDu.de · Jets maximums par défaut. Bonus de panoplie inclus. Hors stats de base, conditions, effets actifs et forgemagie.','DofusDu.de · Maximum rolls by default. Includes set bonuses. Excludes character stats, conditions, active effects and smithmagic.'));
  let found=[],busy=false,seq=0;
  function save(patch){
    const next={...state,...patch};
    try{
      if(!window.comparatifValide(next))throw Error();
      localStorage.setItem(key,JSON.stringify(next));
    }catch{msg.textContent=t('Enregistrement impossible.','Cannot save.');return;}
    state=next;render();
  }
  const api=(cmd,args)=>window.__TAURI__.core.invoke(cmd,args);
  form.onsubmit=async e=>{
    e.preventDefault();const n=++seq,texte=query.value.trim();
    found=[];show();msg.textContent=t('Recherche…','Searching…');
    try{
      const matches=gameText.search(texte);
      const data=matches.length?matches:await api('chercher_equipement',{texte});
      if(n!==seq)return;
      found=data.filter(i=>slots.has(i.type?.name));
      msg.textContent=found.length?'':t('Aucun équipement trouvé.','No equipment found.');
      show();
    }catch{if(n===seq)msg.textContent=t('Catalogue indisponible. Réessaie.','Catalogue unavailable. Retry.');}
  };
  function show(){
    results.replaceChildren();
    for(const i of found){
      const row=node(results,'div','','eqRow');
      window.panierCommun?.image(row,i.ankama_id);
      node(row,'span',gameText.item(i.ankama_id,i.name)+' · '+i.level);
      for(const side of ['A','B']){
        const group=slots.get(i.type.name),same=state[side].filter(j=>slots.get(j.type)===group);
        const full=same.length>=limit(group),exists=same.some(j=>j.id===i.ankama_id);
        const b=button(row,(exists?'✓ ':full?'↻ ':'+ ')+side,async()=>{
          if(busy)return;
          if(full&&!confirm(t('Remplacer ','Replace ')+gameText.item(same[0].id,same[0].name)+' ('+side+') ?'))return;
          busy=true;render();msg.textContent=t('Chargement…','Loading…');
          const start=seq;
          try{
            const item=normalize(await api('lire_equipement',{id:i.ankama_id}));
            if(item.id!==i.ankama_id||item.type!==i.type.name)throw Error();
            if(start===seq)msg.textContent='';
            save({[side]:state[side].filter(j=>!full||j!==same[0]).concat(item)});
          }catch{msg.textContent=t('Fiche indisponible. Réessaie.','Item unavailable. Retry.');}
          finally{busy=false;render();}
        });
        b.disabled=busy||exists||(full&&limit(group)>1);
        if(full&&!exists)b.title=limit(group)>1?t('Retire un objet de ce groupe','Remove an item first'):gameText.item(same[0].id,same[0].name);
      }
    }
  }
  function total(side){
    const box=node(builds,'div'),stats=new Map(),sets=new Map();
    const add=rows=>{for(const r of rows)stats.set(r[0],(stats.get(r[0])||0)+r[state.low?1:2]);};
    node(box,'strong',side+' · '+state[side].length+'/16');
    if(!state[side].length)node(box,'small',t('Ajoute un objet avec + ','Add an item with + ')+side);
    for(const i of state[side]){
      const row=node(box,'div','','eqRow');
      window.panierCommun?.image(row,i.id);
      const details=node(row,'details');node(details,'summary',gameText.item(i.id,i.name));
      for(const [name,a,b] of i.lines)node(details,'small',gameText.stat(name)+' '+a+(a===b?'':' … '+b));
      button(row,'×',()=>save({[side]:state[side].filter(j=>j!==i)})).setAttribute('aria-label',t('Retirer ','Remove ')+gameText.item(i.id,i.name)+' '+side);
      add(i.lines);
      if(i.set)sets.set(i.set.id,i.set);
    }
    for(const set of sets.values()){
      const n=state[side].filter(i=>i.set?.id===set.id).length,bonus=set.tiers[n];
      if(!bonus?.length)continue;
      add(bonus);const d=node(box,'details');node(d,'summary',gameText.set(set.id,set.name)+' × '+n);
      for(const r of bonus)node(d,'small',gameText.stat(r[0])+' '+r[state.low?1:2]);
    }
    return stats;
  }
  function render(){
    builds.replaceChildren();table.replaceChildren();show();
    const a=total('A'),b=total('B');
    copy.disabled=!state.A.length||busy;
    bar.querySelectorAll('button')[1].disabled=busy;
    builds.querySelectorAll('button').forEach(el=>el.disabled=busy);
    const names=[...new Set([...a.keys(),...b.keys()])].sort((x,y)=>gameText.stat(x).localeCompare(gameText.stat(y),en?'en':'fr'));
    for(const res of [false,true]){
      const rows=names.filter(k=>/résist/i.test(k)===res&&(!state.diff||(a.get(k)||0)!==(b.get(k)||0)));
      if(!rows.length)continue;
      const head=node(table,'tr');
      for(const h of [res?t('Résistances','Resistances'):t('Caractéristiques','Stats'),'A','B','B − A'])node(head,'th',h);
      for(const k of rows){
        const row=node(table,'tr'),x=a.get(k)||0,y=b.get(k)||0,d=y-x;
        node(row,'td',gameText.stat(k));node(row,'td',x);node(row,'td',y);node(row,'td',(d>0?'+':'')+d,d>0?'gain':d<0?'loss':'');
      }
    }
    if(!table.rows.length&&names.length)node(table,'caption',t('Aucun écart','No differences'));
  }
  render();
})();
