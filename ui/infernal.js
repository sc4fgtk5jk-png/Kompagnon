(() => {
  const id = key => document.getElementById(key);
  const en = localStorage.getItem('langue') === 'en';
  const t = (fr,english) => en ? english : fr;
  Object.assign(window.KOMPAGNON_EN || {}, {
    'Accueil':'Home','Gérer mon équipe':'Manage my team','Accès rapide':'Quick access',
    'Mon équipe':'My team','Checklist du jour':'Daily checklist','Avis':'Feedback'
  });
  const paths = {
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
    arrow:'M4 12H20M14 6L20 12L14 18',
    crown:'M2 6L7 11L12 4L17 11L22 6L19 18H5ZM6 21H18'
  };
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
    const quick=b.parentNode.id==='quick';
    const glyph=icon(quick?b.dataset.go:'arrow');
    if(quick)b.prepend(glyph);else b.append(glyph);
    b.onclick=()=>go(b.dataset.go);
  }
  const jump=id('jump');
  jump.onchange=()=>{if(jump.value)go(jump.value)};
  function refresh(){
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
    jump.hidden=!id('home').hidden;
    jump.setAttribute('aria-label',t('Aller à…','Go to…'));
    jump.replaceChildren(new Option(jump.getAttribute('aria-label'),''));
    for(const s of document.querySelectorAll('.panneau:not([hidden]) > section')){
      jump.add(new Option(s.querySelector('h2').textContent.trim(),s.id.slice(8)));
    }
    refresh();
  }
  document.addEventListener('rubrique-visible',page);
  const obs=new MutationObserver(refresh);
  for(const key of ['team','checklist-resume','pastille-outils'])obs.observe(id(key),{childList:true,subtree:true,characterData:true});
  id('chef-fin').addEventListener('change',refresh);
  window.addEventListener('load',page);
})();
