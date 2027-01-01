(() => {
  const id = key => document.getElementById(key);
  const en = localStorage.getItem('langue') === 'en';
  const t = (fr,english) => en ? english : fr;
  Object.assign(window.KOMPAGNON_EN || {}, {
    'Accueil':'Home','Gérer mon équipe':'Manage my team','Accès rapide':'Quick access',
    'Mon équipe':'My team','Checklist du jour':'Daily checklist','Avis':'Feedback'
  });
  const paths = {
    search:"M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15L22 22",
    accueil:'M3 10L12 3L21 10V21H15V14H9V21H3Z',
    carte:'M2 5L9 2L15 5L22 2V19L15 22L9 19L2 22ZM9 2V19M15 5V22',
    quetes:'M5 3H19Q22 3 22 8H17M17 6V18Q17 21 14 21H4Q1 21 1 16H13Q13 21 15 21M5 16V3M9 8H13M9 12H13',
    donjons:'M3 3L8 4L20 17L17 20L4 8ZM14 19L19 14M19 19L22 22M14 8L18 4L22 3L21 7L17 11M8 14L3 19L6 22L11 17M4 14L10 20',
    equipe:'M8 3a4 4 0 1 0 .1 0M1 21V19Q1 14 8 14T15 19V21M16 3Q23 7 16 11M18 14Q23 15 22 21',
    outils:'M21 5L16 10L13 7L18 2Q9 0 9 10L2 18L6 22L14 14Q23 15 21 5Z',
    reglages:'M3 6H8M12 6H21M3 17H14M18 17H21M8 3H12V9H8ZM14 14H18V20H14Z',
    almanax:'M3 5H21V21H3ZM7 2V8M17 2V8M3 11H21M8 16H11',
    forgemagie:'M2 9L7 3H17L22 9L12 22ZM2 9H22M12 22L8 9L12 3L16 9Z',
    metiers:'M4 4Q15 1 21 14L13 9L5 22L2 19L10 7Z',
    bilan:'M3 3v18h18M7 16v-3m5 3V9m5 7V5',
    arrow:'M4 12H20M14 6L20 12L14 18',
    crown:'M2 6L7 11L12 4L17 11L22 6L19 18H5ZM6 21H18'
  };
  Object.assign(paths,{
    team:paths.equipe,combat:paths.donjons,'equipe-code':paths.crown,
    gardien:'M12 2L21 6V12Q21 18 12 22Q3 18 3 12V6ZM8 12L11 15L16 9',
    temps:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 6V12L16 15',
    succes:'M6 3H18V9Q18 16 12 16Q6 16 6 9ZM6 5H2Q2 12 7 12M18 5H22Q22 12 17 12M12 16V21M8 21H16',
    dofus:'M20 14C20 24 4 24 4 14C4 8 9 2 12 2S20 8 20 14ZM8 13L12 9L16 13L12 17Z',
    checklist:'M3 5L5 7L8 3M11 5H21M3 12L5 14L8 10M11 12H21M3 19L5 21L8 17M11 19H21',
    bestiaire:'M6 13Q12 4 18 13T12 20Q1 23 6 13ZM3 8a1.5 2 0 1 0 .1 0M9 3a1.5 2 0 1 0 .1 0M15 3a1.5 2 0 1 0 .1 0M21 8a1.5 2 0 1 0 .1 0',
    minuteurs:'M21 14a9 9 0 1 1-18 0a9 9 0 1 1 18 0M12 5V2M9 2H15M18 7L21 4M12 14L16 10',
    farm:'M3 21L16 8M7 17Q1 3 22 2Q21 23 7 17Z',
    comparateur:'M2 5H9V19H2ZM15 5H22V19H15ZM12 2V22',
    calculateurs:'M5 2H19V22H5ZM8 6H16M8 11H9M12 11H13M16 11H16.1M8 16H9M12 16H13M16 16H16.1',
    raccourcis:'M2 5H22V19H2ZM6 10H7M10 10H11M14 10H15M18 10H18.1M8 15H16',
    affichage:'M2 3H22V17H2ZM12 17V21M7 21H17',fermeture:paths.reglages,
    maj:'M12 2V15M6 9L12 15L18 9M3 15V21H21V15',
    depannage:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3L12 14M12 18V17'
  });
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',paths[name]);
    svg.append(path);
    return svg;
  }
  for(const b of id('onglets').children){
    b.firstElementChild.replaceChildren(icon(b.dataset.onglet));
    b.setAttribute('aria-label',b.children[1].textContent);
  }
  id('home-nav').title = t('Accueil','Home');
  id('date-home').textContent = new Date().toLocaleDateString(en?'en-GB':'fr-FR',{weekday:'long',day:'numeric',month:'long'});
  function go(key){
    const sec=id('section-'+key);
    window.choisirOnglet(sec.closest('[data-panneau]').dataset.panneau);
    window.ouvrirRubrique(sec.id);
    sec.scrollIntoView({block:'start'});
  }
  for(const b of document.querySelectorAll('#home [data-go]')){
    b.append(icon('arrow'));
    b.onclick=()=>go(b.dataset.go);
  }
  const groups = {
    equipe: [
      ['Effectif','Roster','team fenetres'],
      ['Combat','Combat','combat'],
      ['Groupe','Party','equipe-code'],
      ['Alertes','Alerts','gardien notif'],
      ['Temps de jeu','Playtime','temps']
    ],
    quetes: [
      ['Suivi','Tracking','quetes ecart'],
      ['Succès','Achievements','succes'],
      ['Dofus','Dofus','dofus la-source'],
      ['Almanax','Almanax','almanax'],
      ['Checklist','Checklist','checklist']
    ],
    donjons: [['Donjons','Dungeons','donjons'],['Bestiaire','Bestiary','bestiaire']],
    outils: [
      ['Minuteurs','Timers','minuteurs'],['Farm','Farming','farm'],['Bilan','Sessions','bilan'],
      ['Métiers','Jobs','metiers'],['Forgemagie','Smithmagic','forgemagie'],
      ['Comparateur','Compare','comparateur'],
      ['Calculs','Calculators','calculateurs']
    ],
    reglages: [
      ['Commandes','Controls','raccourcis mixeur'],
      ['Affichage','Display','affichage en-jeu barre second-ecran'],
      ['Système','System','fermeture veille'],
      ['Mises à jour','Updates','maj'],
      ['Aide','Help','depannage avis credits']
    ]
  };
  const nav=id('groups'), dialog=id('finder'), query=id('query');
  const sections=[...document.querySelectorAll('.panneau > section')];
  const parent=s=>s.closest('[data-panneau]').dataset.panneau;
  const keys=g=>g[2].split(' ');
  const memories=new Map();
  // Les préférences d'accueil ne contiennent ni noms ni données de jeu.
  const defaults=['carte','almanax','forgemagie','metiers'];
  const labels=new Map([['carte',t('Mini-map','Mini-map')],['team',t('Équipe','Team')]]);
  for(const tab of ['outils','quetes','donjons'])
    for(const [fr,english,sections] of groups[tab])
      labels.set(sections.split(' ')[0],t(fr,english));
  const readList=(key,fallback)=>{
    try{
      const data=JSON.parse(localStorage.getItem(key));
      if(Array.isArray(data))return [...new Set(data.filter(k=>labels.has(k)))];
    }catch{}
    return fallback;
  };
  let pins=readList('accueil-favoris',defaults).slice(0,4);
  if(!pins.length)pins=defaults;
  let recent=readList('accueil-recents',[]).slice(0,3);
  function save(key,data){
    try{localStorage.setItem(key,JSON.stringify(data));}
    catch{id('home-info').textContent=t('Stockage indisponible. Modifications temporaires.','Storage unavailable. Temporary changes.');}
  }
  function remember(key){
    if(!labels.has(key)||recent[0]===key)return;
    recent=[key,...recent.filter(k=>k!==key)].slice(0,3);
    save('accueil-recents',recent);
    renderRecent();
  }
  function link(key){
    const b=document.createElement('button');
    b.dataset.go=key;
    b.append(icon(paths[key]?key:key==='team'?'equipe':'outils'),labels.get(key));
    b.onclick=()=>go(key);
    return b;
  }
  function renderRecent(){
    id('home-recent').hidden=!recent.length;
    id('recent-links').replaceChildren(...recent.map(link));
  }
  function renderPins(){
    id('quick').replaceChildren(...pins.map(link));
    id('quick').style.setProperty('--count',pins.length);
  }
  const edit=id('edit-pins'), picker=id('pin-picker');
  edit.textContent=t('Personnaliser','Customize');
  id('recent-title').textContent=t('Dernières rubriques','Recently opened');
  id('pin-reset').textContent=t('Par défaut','Reset');
  id('pin-cancel').textContent=t('Annuler','Cancel');
  id('pin-save').textContent=t('Appliquer','Apply');
  let draft;
  function updatePicker(){
    id('pin-count').textContent=t('Favoris','Favorites')+' · '+draft.length+'/4';
    for(const b of id('pin-options').children){
      const on=draft.includes(b.dataset.go);
      b.setAttribute('aria-pressed',String(on));
      b.disabled=!on && draft.length===4;
    }
    id('pin-save').disabled=!draft.length;
  }
  for(const key of labels.keys()){
    const b=link(key);
    b.onclick=()=>{
      draft=draft.includes(key)?draft.filter(k=>k!==key):[...draft,key];
      updatePicker();
    };
    id('pin-options').append(b);
  }
  edit.onclick=()=>{draft=[...pins];updatePicker();picker.showModal();};
  id('pin-cancel').onclick=()=>picker.close();
  id('pin-reset').onclick=()=>{draft=[...defaults];updatePicker();};
  id('pin-save').onclick=()=>{
    pins=draft;
    save('accueil-favoris',pins);
    renderPins();
    picker.close();
  };
  renderPins();
  renderRecent();
  const resume=id('home-plan');
  resume.textContent=t('Ouvrir mon parcours','Open my route');
  resume.append(icon('arrow'));
  const route=id("ouvrir-parcours");
  resume.onclick=route.onclick=async()=>{
    route.disabled=true;
    resume.disabled=true;
    id('home-info').textContent='';
    try{
      await window.__TAURI__.core.invoke('afficher_guide',{visible:true});
      id('guide-visible').checked=true;
      localStorage.setItem('accueil-plan',String(Date.now()));
      remember('quetes');
    }catch{
      id('home-info').textContent=t('Ouvre le parcours depuis Quêtes → Guide de quêtes.','Open the route from Quests → Quest guide.');
      if(document.body.dataset.onglet==="quetes")message(id("home-info").textContent,"erreur");
    }finally{route.disabled=resume.disabled=false;}
  };
  document.addEventListener('click',e=>{
    const tab=e.target.closest('#onglets [data-onglet]');
    if(tab){
      const key=tab.dataset.onglet;
      remember(key==='carte'?key:nav.querySelector('[aria-pressed=true]')?.dataset.group);
    }
  });
  const openOriginal=window.ouvrirRubrique;
  function showGroups(target){
    const tab=document.body.dataset.onglet, list=groups[tab] || [];
    let saved;
    try{saved=localStorage.getItem('rubrique-'+tab)}catch{}
    const current=list.find(g=>keys(g).includes(target)) || memories.get(tab)
      || list.find(g=>keys(g)[0]===saved) || list[0];
    const visible=current ? keys(current) : [];
    nav.replaceChildren();
    nav.hidden=!current;
    if(!current)return;
    memories.set(tab,current);
    if(target)try{localStorage.setItem('rubrique-'+tab,visible[0])}catch{}
    const panel=document.querySelector('.panneau[data-panneau="'+tab+'"]');
    for(const s of panel.querySelectorAll(':scope > section')){
      s.classList.toggle('outside-group',!visible.includes(s.id.slice(8)));
    }
    for(const group of list){
      const b=document.createElement('button');
      b.textContent=t(group[0],group[1]);
      b.dataset.group=keys(group)[0];
      b.prepend(icon(b.dataset.group));
      b.setAttribute('aria-pressed',String(group===current));
      b.onclick=()=>{
        showGroups(b.dataset.group);
        remember(b.dataset.group);
        nav.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
        window.scrollTo(0,0);
      };
      nav.append(b);
    }
    if(visible.length===1)openOriginal('section-'+visible[0]);
  }
  window.ouvrirRubrique=key=>{
    const sec=id(key);
    if(sec && parent(sec)===document.body.dataset.onglet){
      showGroups(key.slice(8));
      remember(key.slice(8));
    }
    openOriginal(key);
  };
  // Les champs conservent leurs identifiants et leurs écouteurs d’origine.
  for(const title of document.querySelectorAll('.field-title')){
    const field=title.nextElementSibling;
    if(!field || field.id!==title.htmlFor)continue;
    const wrap=document.createElement('div');
    wrap.className='form-field';
    wrap.dataset.field=field.id;
    title.before(wrap);
    wrap.append(title,field);
  }
  const topButton=id('back-top');
  function updateTop(){
    const hide=window.scrollY<300;
    if(topButton.hidden!==hide)topButton.hidden=hide;
  }
  window.addEventListener('scroll',updateTop,{passive:true});
  topButton.onclick=()=>window.scrollTo(0,0);
  const guideList=id('dofus-liste');
  function filterGuide(){
    const words=clean(id('guide-query').value).split(/\s+/);
    const unfinished=id('guide-unfinished').checked;
    const cards=guideList.querySelectorAll('.dofus-carte');
    let count=0;
    for(const card of cards){
      const text=clean([...card.querySelectorAll('.dofus-titre strong,.dofus-quetes .lien')]
        .map(el=>el.textContent).join(' '));
      card.hidden=(unfinished&&card.classList.contains('finie'))||!words.every(w=>text.includes(w));
      if(!card.hidden)count++;
    }
    id('guide-count').textContent=cards.length?count+' / '+cards.length:'';
    id('guide-empty').hidden=cards.length===0||count>0;
  }
  id('guide-query').oninput=filterGuide;
  id('guide-unfinished').onchange=filterGuide;
  new MutationObserver(filterGuide).observe(guideList,{childList:true});
  window.addEventListener('load',filterGuide);
  Object.assign(window.KOMPAGNON_EN||{},{
    'Filtrer les Dofus':'Filter Dofus','Nom du Dofus ou de la quête':'Dofus or quest name',
    'À terminer':'Unfinished','Aucun résultat. Essaie un autre nom ou désactive le filtre.':'No results. Try a different name or clear the filter.',
    'Retour en haut':'Back to top','Rechercher':'Search','Nom du minuteur':'Timer name',
    'Durée':'Duration','Ressource ou monstre':'Resource or monster','Personnage':'Character',
    'Prix unitaire':'Unit price','Objet à fabriquer':'Item to craft','Quantité':'Quantity',
    'Mode de jeu':'Game mode','Famille':'Family','Métier':'Profession','Équipement':'Equipment',
    'Ex. Frêne, Bouftou…':'E.g. Ash, Gobball…','Ex. Enclos Cra':'E.g. Cra paddock',
    'Kamas (facultatif)':'Kamas (optional)','Donjon, boss ou niveau…':'Dungeon, boss or level…',
    'Nom du monstre…':'Monster name…','3 lettres minimum':'At least 3 letters'
  });
  const label=s=>s.querySelector('h2').textContent.trim().replace(/^[^\p{L}\d]+/u,'');
  const clean=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
  const aliases={
    combat:'chef leader initiative tour switch auto focus ordre voix fin combat retour',
    team:'initiative team équipe ordre perso personnages raccourci',maj:'version update maj sauvegarde backup installation retour',
    'en-jeu':'overlay fenêtres guide chasse',mixeur:'audio volume son',barre:'overlay barre flottante',
    quetes:'guide chasse trésor',affichage:'langue taille opacité palette couleur apparence densité',comparateur:'équipement stuff stats résistances panoplie', calculateurs:'craft dégâts',
    fenetres:'couleur cadre',depannage:'diagnostics diagnostic dossier mode sûr bilan erreurs journal sauvegardes historique',notif:'notifications téléphone ntfy'
  };
  function results(){
    const words=clean(query.value).split(/\s+/);
    const matches=id('matches');
    matches.replaceChildren();
    for(const sec of sections){
      const key=sec.id.slice(8);
      const tab=document.querySelector('#onglets [data-onglet="'+parent(sec)+'"]').children[1].textContent;
      const title=label(sec);
      const terms=clean([tab,title,key,aliases[key],sec.dataset.resume].join(' '));
      if(!words.every(word=>terms.includes(word)))continue;
      const b=document.createElement('button'), small=document.createElement('small');
      b.textContent=title;
      small.textContent=tab;
      b.append(small);
      b.onclick=()=>{dialog.close();go(key);sec.tabIndex=-1;sec.focus({preventScroll:true})};
      matches.append(b);
    }
    window.chercherFiches();
    if(!matches.children.length)matches.textContent=t('Aucune rubrique trouvée.','No matching sections.');
  }
  id('find-feature').prepend(icon('search'));
  id('find-feature').onclick=()=>{query.value='';results();dialog.showModal();query.focus()};
  id('close-find').onclick=()=>dialog.close();
  query.oninput=results;
  query.onkeydown=e=>{
    if(e.key==='Enter'||e.key==='ArrowDown'){
      e.preventDefault();
      const first=id('matches').querySelector('button');
      if(!first)return;
      if(e.key==='Enter')first.click();else first.focus();
    }
  };
  id('version').onclick=()=>go('maj');
  function summary(){
    const home=!id('home').hidden;
    if(!home && document.body.dataset.onglet!=='equipe')return;
    const zone=id(home?'pulse':'battle-summary');
    const entries=[
      ['crown',t('Chef choisi','Leader'),id('chef-fin').value||t('Aucun','None'),'combat'],
      ['donjons',t('Changement de tour','Turn switching'),id('focus-auto').checked?t('Actif','On'):t('Inactif','Off'),'combat'],
      home?['reglages',t('Mises à jour','Updates'),id('maj-auto').checked?t('Automatiques','Automatic'):t('Manuelles','Manual'),'maj']:
        ['equipe',t('Ordre de jeu','Turn order'),id('ordre-auto').checked?t('Automatique','Automatic'):t('Manuel','Manual'),'team']
    ];
    const state=JSON.stringify(entries);
    if(zone.dataset.state===state)return;
    zone.dataset.state=state;
    zone.replaceChildren();
    for(const [glyph,title,value,key] of entries){
      const b=document.createElement(home||key==='team'?'button':'div');
      const text=document.createElement('span'),strong=document.createElement('strong');
      text.textContent=title;
      strong.textContent=value;
      text.append(strong);
      b.append(icon(glyph),text);
      if(b.tagName==='BUTTON')b.onclick=()=>go(key);
      zone.append(b);
    }
  }
  for(const key of ['focus-auto','ordre-auto','maj-auto'])id(key).addEventListener('change',summary);
  Object.assign(window.KOMPAGNON_EN||{},{
    'Taille des fenêtres en jeu':'In-game window size','Guide, carnet PL, chasse et carte':'Guide, PL log, hunts and map',
    'Suggérer la fiche du donjon':'Suggest the dungeon guide','Donjon repéré en jeu':'Dungeon detected in game',
    'Rechercher…':'Search…','Rechercher dans Tizécaille':'Search Tizécaille','← Tous les résultats':'← All results','Clé et monstres':'Key and monsters','Salles':'Rooms','Stratégie':'Strategy','Faiblesses':'Weaknesses',
    'Chef, initiative, raccourcis…':'Leader, initiative, shortcuts…',
    'Les personnages connectés apparaissent ici. Ajuste leur ordre avec les flèches, puis enregistre ton équipe.':'Connected characters appear here. Use the arrows to reorder them, then save your team.'
  });


  function refresh(){
    summary();
    if(id('home').hidden)return;
    const people=typeof config!=='undefined' && config?.persos ? persosConnectes() : [];
    const roster=id('roster');
    roster.replaceChildren();
    if(!people.length)roster.textContent=t('Aucun personnage connecté.','No characters connected.');
    for(const {p} of people){
      const row=document.createElement('div'),avatar=document.createElement('b'),name=document.createElement('span');
      avatar.textContent=p.nom.slice(0,1).toUpperCase();
      avatar.style.color=p.couleur;
      name.textContent=p.nom;
      name.title=p.nom;
      row.append(avatar,name);
      if(id('chef-fin').value===p.nom){
        row.title=t('Chef sélectionné','Selected leader');
        row.append(icon('crown'));
      }
      if(p.actif===false)row.append(t('De côté','Aside'));
      roster.append(row);
    }
    const daily=id('checklist-resume').textContent.trim();
    const m=daily.match(/(\d+)\s*\/\s*(\d+)/);
    id('daily').textContent=daily || t('Ajouter une tâche','Add a task');
    id('done').max=Number(m?.[2])||1;
    id('done').value=Number(m?.[1])||0;
    id('timers').textContent=id('pastille-outils').textContent || t('Aucun minuteur en cours','No running timers');
  }
  function page(){
    showGroups();
    refresh();
  }
  document.addEventListener('rubrique-visible',page);
  const obs=new MutationObserver(refresh);
  for(const key of ['team','checklist-resume','pastille-outils'])obs.observe(id(key),{childList:true,subtree:true,characterData:true});
  id('chef-fin').addEventListener('change',refresh);
  window.addEventListener('load',()=>{
    if(localStorage.getItem('onglet-principal')==='combat')showGroups('combat');
    page();
  });
})();
