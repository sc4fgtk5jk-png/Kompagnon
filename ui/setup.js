// The wizard only stages choices. The team, detection and save routine belong to app.js.
(()=>{
  const id=k=>document.getElementById(k);
  const en=localStorage.getItem('langue')==='en';
  const t=(fr,english)=>en?english:fr;
  const dialog=id('team-setup'), invite=id('setup-invite'), leader=id('setup-leader');
  const pages=[...dialog.querySelectorAll('article')];
  const next=id('setup-next'),back=id('setup-prev'),cancel=id('setup-cancel');
  const heading=id('setup-title'),error=id('setup-error'),refresh=id('setup-refresh');
  const titles=[t('Ton équipe','Your team'),t('Pendant le combat','During combat'),t('Vérifie tes choix','Review your settings')];
  let step=0,busy=false,ready=document.body.dataset.setupReady==="1",review='';
  const active=()=>config.persos.filter(p=>p.nom.trim()&&p.actif!==false);
  const signature=()=>JSON.stringify(active().map(p=>p.nom));
  const say=(key,fr,english)=>{id('setup-'+key).textContent=t(fr,english)};
  say('launch','Assistant','Team setup');
  say('offer','Premiers pas','Getting started');
  say('intro','Vérifie ton équipe et choisis comment changer de fenêtre en combat.','Check your team and choose how to switch windows during combat.');
  say('start','Configurer mon équipe','Set up my team');
  say('later','Plus tard','Later');
  say('refresh','Actualiser','Refresh');
  say('prev','Retour','Back');
  say('cancel','Annuler','Cancel');
  say('label','Retour au chef après le combat','Return to the leader after combat');
  say('hint','Choisis le chef du groupe dans Dofus, même si un autre personnage joue en premier. Cette option expérimentale utilise la reconnaissance de texte de Windows sur le bilan du combat.','Choose your Dofus party leader, even if another character goes first. This experimental option uses Windows text recognition on the combat results screen.');
  say('switch-label','Passer au personnage dont c’est le tour','Switch to the character whose turn it is');
  say('switch-help','Tizécaille réagit au clignotement de la fenêtre. Tu gardes la main sur chaque action en jeu.','Tizécaille responds when the window flashes. You control every in-game action.');
  say('order-label','Apprendre l’ordre des tours','Learn the turn order');
  say('order-help','Réorganiser l’équipe selon les tours observés au premier round.','Reorder your team using the turns observed in the first round.');
  say('save-help','Le bouton enregistre aussi les modifications en attente dans la fenêtre principale. Pour ajuster les raccourcis, ouvre Réglages → Commandes.','Saving also applies pending changes in the main window. To adjust shortcuts, open Settings → Controls.');
  const disabled=t('Désactivé','Off'),on=t('Activé','On');
  const row=(host,name,value)=>{
    const line=document.createElement('div'),label=document.createElement('span'),text=document.createElement('strong');
    label.textContent=name;text.textContent=value;line.append(label,text);host.append(line);
  };
  function roster(){
    const list=id('setup-list'),people=active();
    list.replaceChildren();
    for(const p of people)row(list,p.nom,fenetreDuPerso(p.nom)?t('En ligne','Online'):t('Hors ligne','Offline'));
    id('setup-status').textContent=people.length?
      t('Personnages actifs uniquement. Pour modifier cette liste, ouvre Équipe → Effectif.','Active characters only. To change this list, open Team → Roster.'):
      t('Connecte tes personnages dans Dofus, puis actualise. Si tu les as mis de côté, réactive-les dans Équipe → Effectif.','Connect your characters in Dofus, then refresh. If you set them aside, reactivate them in Team → Roster.');
    next.disabled=!people.length;
  }
  function show(n){
    step=n;error.textContent='';next.disabled=false;
    pages.forEach((v,i)=>v.hidden=i!==n);
    heading.textContent=titles[n];
    id('setup-count').textContent=t('ÉTAPE ','STEP ')+(n+1)+' / 3';
    id('setup-progress').value=n+1;
    back.hidden=!n;
    next.textContent=n===2?t('Enregistrer et terminer','Save and finish'):t('Continuer','Continue');
    if(!n)roster();
    if(n===1){
      const choice=leader.value;
      leader.replaceChildren(new Option(disabled,''),...active().map(p=>new Option(p.nom,p.nom)));
      leader.value=choice;
      if(leader.selectedIndex<0){
        leader.value='';
        error.textContent=t('Le chef précédent est absent de la liste active. Choisis un autre personnage ou laisse le retour désactivé.','The previous leader is not active. Choose another character or leave the return option off.');
      }
    }
    if(n===2){
      review=signature();
      const summary=id('setup-summary');
      summary.replaceChildren();
      row(summary,t('Équipe','Team'),active().map(p=>p.nom).join(' · '));
      row(summary,t('Retour au chef','Return to leader'),leader.value||disabled);
      row(summary,t('Changement automatique','Auto-switch'),id('setup-switch').checked?on:disabled);
      row(summary,t('Ordre appris','Learn turn order'),id('setup-order').checked?on:disabled);
    }
    dialog.scrollTop=0;heading.focus({preventScroll:true});
  }
  function open(){
    if(!ready||dialog.open)return;
    const current=id('chef-fin').value||config.chef_fin||'';
    leader.replaceChildren(new Option(current,current));
    id('setup-switch').checked=id('focus-auto').checked;
    id('setup-order').checked=id('ordre-auto').checked;
    dialog.showModal();show(0);
  }
  function lock(value){
    busy=value;
    for(const b of [next,back,cancel,refresh])b.disabled=value;
  }
  refresh.onclick=async()=>{lock(true);try{await actualiser()}finally{lock(false);roster()}};
  back.onclick=()=>show(step-1);
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  next.onclick=async()=>{
    if(!active().length || (step===2&&review!==signature()) ||
        (step>0&&leader.value&&!active().some(p=>p.nom===leader.value))){
      show(0);error.textContent=t('L’équipe a changé. Vérifie la liste.','Your team changed. Check the list again.');return;
    }
    if(step<2){show(step+1);return}
    const chief=id('chef-fin'),focus=id('focus-auto'),order=id('ordre-auto');
    const before=[chief.value,focus.checked,order.checked];
    const saved=[config.chef_fin,config.focus_auto,config.ordre_auto];
    if(![...chief.options].some(o=>o.value===leader.value)){
      show(0);error.textContent=t('Actualise la liste des personnages.','Refresh the character list.');return;
    }
    lock(true);
    chief.value=leader.value;focus.checked=id('setup-switch').checked;order.checked=id('setup-order').checked;
    try{
      if(await enregistrer()){
        dialog.close();dismiss();
      }else{
        [chief.value,focus.checked,order.checked]=before;
        [config.chef_fin,config.focus_auto,config.ordre_auto]=saved;
        error.textContent=t('Enregistrement impossible. Vérifie tes réglages puis réessaie.','Could not save. Check your settings and retry.');
      }
    }finally{lock(false)}
  };
  function dismiss(){
    invite.hidden=true;
    try{localStorage.removeItem('setup-offer')}catch{}
  }
  function offer(){
    if(ready&&id('welcome-language').hidden&&localStorage.getItem('setup-offer')==='1')invite.hidden=false;
  }
  id('setup-later').onclick=dismiss;
  id('setup-launch').onclick=id('setup-start').onclick=open;
  document.addEventListener('setup-language',offer);
  document.addEventListener('setup-ready',()=>{ready=true;id('setup-launch').disabled=false;offer()});
  if(ready){id('setup-launch').disabled=false;offer()}
  new MutationObserver(()=>{if(dialog.open&&!step&&!busy)roster()}).observe(id('team'),{childList:true});
})();
