// Test local sans clic ni frappe. Les données des fenêtres et les commandes Tauri sont factices.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const {pathToFileURL}=require('url');
// La CI n'a pas accès au cache de travail. Elle vérifie les composants avec
// des données fictives. Le contrôle complet local reste le mode par défaut.
const horsLigne=process.argv.includes('--hors-ligne');
const data=horsLigne?[{id:310,nom:'Essai',niveau:1,departs:[],prerequis:[],objets:[],sous_zones:[],
 etapes:[{id:1,nom:'Test',objectifs:[{id:1161,texte:'Repère de test',x:-27,y:-31,monde:1,origine:'guide',positions:[],objets:[],mondes_possibles:[]}]}]}]:require('../../audit-cache/fiches.json');
const stub=fs.readFileSync(path.join(__dirname,'stub.js'),'utf8');
const read=n=>require('../../src-tauri/src/'+n+'.json');
// En CI les objectifs DofusDB sont absents. Utiliser les repères livrés
// dans des quêtes minimales pour vérifier leur affichage sans accès au jeu.
if(horsLigne){
 const modele=data[0], exemple=modele.etapes[0].objectifs[0];
 const ajouter=(id,coord,monde,variable=false,positions=[])=>{
  const [x,y]=coord??[null,null];
  const objectif={...exemple,id,x,y,monde,variable,positions};
  data.push({...modele,id:100000+id,etapes:[{...modele.etapes[0],objectifs:[objectif]}]});
 };
 for(const [id,r] of Object.entries(read('reperes_quetes'))){
  if(!r.camp)ajouter(Number(id),r.cartes?.[0],r.monde,!!r.variable,r.cartes?.length>1?r.cartes:[]);
 }
 for(const r of read('mondes_quetes'))for(const id of r.objectifs)ajouter(id,r.position,r.monde);
 ajouter(999998,null,null);
}
const fixtures={dofus:read('dofus_connus').dofus,evenements:read('evenements').evenements};
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,chromiumSandbox:true});
try{
const ctx=await browser.newContext({locale:'fr-FR'});
await ctx.route(/^https?:/,r=>r.abort());
await ctx.addInitScript({content:'('+stub.trim()+')('+JSON.stringify(fixtures)+')'});
const errors=[];
async function page(file){
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.goto(pathToFileURL(path.resolve('ui',file)).href);await p.waitForTimeout(500);return p;
}
const zones=await page('guide.html');
await zones.evaluate(()=>{window.__testZone="panne";modeRecherche="zones";afficherRecherche()});
await zones.locator('.zone-ligne').first().click();
await zones.getByText('Quêtes de cette zone momentanément indisponibles.',{exact:false}).first().waitFor();
await zones.evaluate(()=>window.__testZone="partiel");
await zones.getByText('Réessayer',{exact:true}).first().click();
await zones.getByText('Fiches indisponibles sur DofusDB (1 sur 2).',{exact:false}).first().waitFor();
await zones.evaluate(()=>window.__testZone="ok");
await zones.getByText('Réessayer',{exact:true}).first().click();
await zones.getByText('/ 2 faites',{exact:false}).first().waitFor();
assert((await zones.locator('#contenu').innerText()).includes('/ 2 faites'));
await zones.evaluate(()=>{window.__testZone="attente";afficherZone({nom:'Test',quetes:[101]})});
await zones.waitForFunction(()=>!!window.__finZone);
await zones.evaluate(()=>{afficherRecherche();window.__finZone()});
await zones.locator('.zone-ligne').first().waitFor();
assert.equal(await zones.locator('.zone-ligne').count(),2);
assert(!(await zones.locator('#contenu').innerText()).includes('triées par niveau'));
await zones.close();
const guide=await page('guide.html');
assert(await guide.evaluate(()=>{
 const sites=new Set(["www.dofuspourlesnoobs.com","www.dofuserie.com","lemondedesdouze.fr","teckium.fr"]);
 return Object.keys(window.guidesQuetes).length>=280 && Object.entries(window.guidesQuetes).every(([id,urls])=>
   urls.length && urls.every(u=>new URL(u).protocol==="https:"&&sites.has(new URL(u).hostname))
   && boutonsSolution("Essai",id).querySelectorAll('button').length===urls.length);
}));
assert(await guide.evaluate(()=>{
  for(const [id,g] of Object.entries(window.parcoursGroupes)){
    if(!g.lieux.length||!g.ids.length||new Set(g.ids).size!==g.ids.length)return false;
    const q={id:+id},e={objectifs:g.ids.map(id=>({id}))};
    const bloc=perso=>parcoursGroupe(q,e,perso);
    const coche=bloc("testA").querySelector("input");
    coche.checked=true;coche.dispatchEvent(new Event("change"));
    if(!bloc("testA").querySelector("input").checked||bloc("testB").querySelector("input").checked)return false;
    if(bloc("testA").querySelectorAll(".pos").length!==g.lieux.length)return false;
    if(cibleDe({etapes:[e]},{faits:[],etape:0}))return false;
  }
  return true;
}));
const checks=await guide.evaluate(fiches=>{
 let n=0;
 for(const q of fiches)for(const e of q.etapes)for(const o of e.objectifs){
  const c=cibleDe({etapes:[{objectifs:[o]}]},{faits:[],etape:0});
  if(o.conflit||o.hors_atlas||o.x==null){if(c)throw Error('fausse cible '+o.id);}
  else if(!c||c.x!==o.x||c.y!==o.y||c.monde!==(o.monde||undefined)||boutonPosition(c.x,c.y,'').textContent!=='['+o.x+','+o.y+']')throw Error('coordonnées '+o.id);
  n++;
 }
 return n;
},data);
console.log('Objectifs contrôlés',checks);
async function afficher(id){
 const q=data.find(q=>q.etapes.some(e=>e.objectifs.some(o=>o.id===id)));
 return guide.evaluate(async ({q,id})=>{
  quetes[q.id]=q;
  if (q.id===2108) suiviComplet().directionLired = id>=15644 && id<=15663 ? directionsLired[Math.floor((id-15644)/5)] : "";
  Object.assign(suiviComplet(),{quete:{id:q.id,nom:q.nom},etape:q.etapes.findIndex(e=>e.objectifs.some(o=>o.id===id)),faits:q.etapes.flatMap(e=>e.objectifs.filter(o=>o.id!==id).map(o=>o.id))});
  await afficher();
  return {contenu:document.getElementById('contenu').textContent,cible:JSON.parse(localStorage.getItem('carte-objectif'))};
 },{q,id});
}
const choix17=await afficher(14115);
assert(choix17.contenu.includes("Emplacements possibles"));
// Les enquêtes et collectes ont plusieurs destinations pour un même objectif.
for(const [id,quete,attendu] of [[12284,1853,[[-68,31,1],[-20,39,1]]],
                                [19005,2491,[[1,-15,1],[1,-18,1],[5,-16,1]]],
                                [19700,2569,[[18,56,1],[20,56,1],[21,55,1],[21,54,1],[20,53,1],[19,54,1]]],
                                [1052,258,[[-35,-56,1],[-35,-55,1]]],
                                [11700,1794,[[16,-59,1],[16,-60,1],[15,-60,1]]],
                                [11899,1816,[[16,-57,1],[15,-57,1]]],
                                [12203,1845,[[-28,-31,1],[-63,29,1]]],
                                [12555,1873,[[-17,21,1],[-14,21,1]]],
                                [12577,1875,[[-14,27,1],[-15,27,1],[-17,28,1],[-17,25,1]]],
                                [15846,2117,[[3,2,26],[2,3,26],[4,3,26]]],
                                [17005,2204,[[-2,-2,28],[-1,-3,28]]],
                                [18060,2408,[[-11,-13,1],[25,-33,1]]],
                                [19404,2518,[[10,5,34],[23,26,34],[5,12,34],[1,17,34],[7,12,34]]],
                                [18259,2421,[[4,3,30],[3,3,30],[2,4,30],[2,2,30]]],
                                [18261,2421,[[1,3,30],[1,1,30],[0,1,30]]],
                                [18267,2421,[[4,1,30],[2,1,30],[0,2,30],[1,4,30]]],
                                [4819,757,[[-53,37,1],[-55,36,1]]],
                                [8805,1544,[[8,7,14],[8,8,14],[5,9,14],[5,7,14]]],
                                [18627,2464,[[36,-81,1],[36,-82,1]]],
                                [18979,2489,[[40,-84,1],[38,-80,1],[38,-78,1],[38,-77,1]]],
                                [18981,2489,[[23,-80,1],[22,-81,1]]],
                                [19147,2500,[[-11,-37,1],[-11,-38,1],[-11,-39,1],[-10,-38,1],[-9,-37,1],[-9,-39,1]]],
                                [19148,2500,[[-12,-38,1],[-12,-39,1],[-13,-40,1],[-13,-41,1],[-11,-41,1],[-10,-41,1],[-10,-40,1],[-9,-40,1],[-10,-39,1],[-10,-37,1]]],
                                [19152,2500,[[-11,-37,1],[-12,-38,1],[-13,-41,1],[-12,-39,1],[-9,-39,1]]],
                                [19321,2523,[[5,10,34],[7,10,34],[8,11,34]]],
                                [19357,2530,[[3,13,34],[4,12,34],[5,13,34],[6,12,34],[4,10,34]]],
                                [19563,2551,[[18,63,1],[19,61,1],[23,62,1],[24,62,1]]],
                                [19566,2551,[[21,66,1],[18,64,1],[18,63,1]]],
                                [18329,2426,[[-4,5,1],[39,-53,1]]],
                                [18550,2453,[[2,12,1],[2,13,1],[1,14,1]]],
                                [18557,2453,[[0,16,1],[0,17,1],[-1,17,1]]],
                                [18559,2453,[[0,18,1],[-2,17,1]]],
                                [18566,2451,[[-4,15,1],[-4,14,1],[-3,14,1],[-3,15,1],[-2,16,1],[-1,16,1]]],
                                [16433,2152,[[24,-24,1],[26,-25,1]]],
                                [16546,2154,[[18,-33,1],[17,-35,1],[16,-36,1],[16,-34,1],[15,-34,1],[14,-34,1],[15,-33,1],[16,-32,1]]],
                                [16947,2158,[[18,-29,1],[23,-29,1]]],
                                [17113,2189,[[24,-22,1],[23,-32,1],[21,-38,1]]],
                                [18118,2160,[[35,-44,1],[36,-45,1],[37,-46,1],[38,-46,1],[39,-46,1]]],
                                [15806,2116,[[2,1,24],[0,0,24]]],
                                [16102,2132,[[0,2,25],[0,1,25],[2,1,25],[2,2,25],[2,3,25],[3,3,25],[3,2,25],[4,3,25]]],
                                [14810,2058,[[-1,-2,21],[-1,-8,21],[-2,-3,21]]],
                                [14846,2060,[[-1,-9,21],[-2,-9,21],[-2,-10,21]]],
                                [15116,2087,[[-83,-14,22],[-82,-16,22],[-81,-17,22],[-83,-18,22],[-85,-18,22]]],
                                [11232,1756,[[20,25,1],[21,22,1]]],
                                [11377,1774,[[-15,-60,1],[-12,-62,1],[-14,-62,1]]],
                                [15920,2119,[[3,0,26],[4,1,26]]],
                                [18715,2472,[[35,-70,1],[34,-70,1]]],
                                [18718,2472,[[31,-68,31],[31,-64,31]]],
                                [19073,2492,[[2,-5,1],[4,-4,1],[4,-5,1]]],
                                [19077,2492,[[8,-4,1],[7,-4,1],[8,-2,1]]],
                                [12099,1832,[[6,-73,1],[5,-74,1]]],
                                [16077,2133,[[3,3,25],[4,1,25],[1,0,25]]],
                                [18124,2407,[[26,-30,1],[27,-29,1],[27,-27,1]]],
                                [18135,2407,[[38,-47,1],[22,-29,1]]],
                                [18149,2407,[[-1,1,28],[-1,2,28],[0,1,28]]],
                                [17037,2201,[[-1,-5,28],[-2,-3,28]]],
                                [17045,2201,[[-1,4,28],[1,2,28]]],
                                [8715,1538,[[6,2,14],[8,4,14],[8,3,14]]],
                                [18490,2445,[[24,-35,1],[24,-33,1],[25,-31,1],[26,-30,1]]],
                                [18861,2475,[[27,-87,1],[26,-87,1],[27,-86,1]]],
                                [18154,2411,[[-2,8,1],[-4,10,1]]],
                                [18156,2411,[[-10,-38,1],[-5,-23,1],[-3,-29,1]]],
                                [18635,2465,[[37,-79,1],[39,-81,1],[37,-82,1]]],
                                [13151,1913,[[-10,-13,1],[4,8,1]]],
                                [8682,1525,[[-43,-17,1],[-43,-19,1],[-40,-18,1],[-41,-17,1],[-41,-16,1]]],
                                [14770,2054,[[-68,-86,1],[-66,-85,1],[-72,-86,1],[-71,-84,1],[-76,-85,1]]],
                                [15000,2079,[[-2,26,36],[-4,27,36],[-5,27,36],[-6,28,36]]],
                                [18198,2415,[[39,-55,1],[43,-58,1]]]]){
await afficher(id);
assert.deepEqual(await guide.evaluate(async({id,quete})=>{
 const q=quetes[quete],o=q.etapes.flatMap(e=>e.objectifs).find(o=>o.id===id);
 const parcours=[];
 for(const p of o.positions){
   const cible=JSON.parse(localStorage.getItem('carte-objectif'));
   parcours.push([cible.x,cible.y,cible.monde]);
   noterLieu(o,cle(),p,true);
   await afficher();
 }
 for(const p of o.positions)noterLieu(o,cle(),p,false);
 await afficher();
 return parcours;
},{id,quete:horsLigne?100000+id:quete}),attendu,"parcours "+id);
}
if(horsLigne){
 const vide=await afficher(999998);
 assert(!vide.cible&&vide.contenu.includes('Position inconnue'));
 for(const [id,r] of Object.entries(read('reperes_quetes'))){
  if(r.camp)continue;
  const vue=await afficher(Number(id));
  if(r.variable)assert(!vue.cible,'étape sans trajet '+id);
  else assert.deepEqual([vue.cible?.x,vue.cible?.y,vue.cible?.monde],[...r.cartes[0],r.monde],'repère '+id);
 }
}else{
for(const t of Object.values(read('passages_temple')))for(const id of t.objectifs){
 const v=await afficher(id);
 assert(!v.cible && v.contenu.includes('Accès par ton temple') && v.contenu.includes('Domaine des dieux'),'temple '+id);
}
for(const r of read('mondes_quetes'))for(const id of r.objectifs){
 const v=await afficher(id);
 assert.deepEqual([v.cible?.x,v.cible?.y,v.cible?.monde],[...r.position,r.monde],"monde "+id);
}
for(const [id,r] of Object.entries(read('reperes_quetes'))){
 const vue=await afficher(+id);
 if(r.camp||r.variable)assert(!vue.cible,'mobile '+id);
 else assert.deepEqual([vue.cible?.x,vue.cible?.y,vue.cible?.monde],[...r.cartes[0],r.monde],'destination '+id);
}
assert(await guide.evaluate(async q=>{
 const base=q.etapes[0].objectifs.filter(o=>o.id<15644).map(o=>o.id);
 const s={etape:0,faits:base};
 if(cibleDe(q,s)!==null || !etapePourSuivi(q,s,0).attenteLired)return false;
 for(const [i,directionLired] of directionsLired.entries()){
   const chemin={...s,directionLired};
   const ids=etapePourSuivi(q,chemin,0).objectifs.map(o=>o.id).filter(id=>id>=15644&&id<=15663);
   if(ids.length!==5||ids[0]!==15644+5*i||ids[4]!==15648+5*i)return false;
   if(cibleDe(q,chemin)?.id!==ids[0])return false;
 }
 quetes[q.id]=q;
 Object.assign(suiviComplet(),s,{quete:{id:q.id,nom:q.nom},directionLired:'Sud'});
 await afficher();
 if(document.querySelector('#direction-lired')?.value!=='Sud')return false;
 await objectifFaitSurCarte({id:15645,perso:cle(),quete_id:q.id,x:16,y:21});
 if(suiviComplet().faits.includes(15645))return false;
 return cibleDe(q,s)===null && cibleDe(q,suiviComplet())?.id===15649;
},data.find(q=>q.id===2108)));
for(const choix of ["0","1"]){
 await guide.evaluate(v=>ecrireLocal("camp-vulkania-"+cle(),v),choix);
 const {cible}=await afficher(8631);
 assert.deepEqual([cible.x,cible.y, cible.monde],choix==="0"?[-54,34,1]:[-49,47,1]);
}
const temoin=data.flatMap(q=>q.etapes.flatMap(e=>e.objectifs)).find(o=>o.id===3535);
assert.equal(temoin.y,-24);
temoin.conflit=[7,-26]; // désaccord synthétique futur
const c=await afficher(3535);assert(!c.cible&&c.contenu.includes('À vérifier'));
for (const [id,nom] of [[18601,'Orsaine'],[18602,'Ganymède'],[18988,'Oraurme'],[18989,'temple']]) {
 const vue=await afficher(id);
 assert(!vue.cible && vue.contenu.includes(nom) && !vue.contenu.includes("Position inconnue"),"tutoriel "+id);
}
const groupes=new Set(await guide.evaluate(()=>Object.values(window.parcoursGroupes).flatMap(g=>g.ids)));
const objectifsCatalogue=data.flatMap(q=>q.etapes.flatMap(e=>e.objectifs));
const communs=objectifsCatalogue.filter(o=>groupes.has(o.id)&&o.x==null&&!o.variable);
assert.deepEqual(new Set(communs.map(o=>o.id)),groupes,'Objectifs des parcours communs');
for(const commun of communs){
 const vue=await afficher(commun.id);
 assert(!vue.cible&&vue.contenu.includes('Voir le parcours commun'));
}
const sansRepere=objectifsCatalogue.find(o=>!groupes.has(o.id)&&o.x==null&&!o.camp&&!o.variable&&!o.milice&&!o.conflit&&!o.hors_atlas);
if(sansRepere){
const inconnu=await afficher(sansRepere.id);assert(!inconnu.cible&&inconnu.contenu.includes('Position inconnue'));
}
const corrige=await afficher(3730);assert.equal(corrige.cible.x,-1);assert.equal(corrige.cible.y,-39);
const incertain=data.flatMap(q=>q.etapes.flatMap(e=>e.objectifs)).find(o=>o.mondes_possibles?.length>1) ??
 {id:999999,x:1,y:0,monde:null,positions:[],mondes_possibles:[[1,'Monde des Douze'],[30,'Cauchemar des Ravageurs']]};
assert(await guide.evaluate(o=>{
 const q={etapes:[{objectifs:[o]}]};
 if(cibleDe(q,{}).monde)return false;
 const monde=o.mondes_possibles[1][0];
 ecrireLocal(cleMonde(o),monde);
 return cibleDe(q,{}).monde===monde;
},incertain));
assert(await guide.evaluate(q=>{
 const pages=[5423,5424,5425,5426,5427];
 return pages.every((_,i)=>!cibleDe(q,{faits:pages.slice(0,i)})) &&
   cibleDe(q,{faits:pages})?.id===5428;
},data.find(q=>q.id===866)));
for(const id of [5423,5424,5425,5426,5427]){
 const page=await afficher(id);
 assert(!page.cible && page.contenu.includes('Kanigrous hivernaux'));
}
const docker=await afficher(5428);assert.deepEqual([docker.cible.x,docker.cible.y],[-30,-84]);
const kwapa=await afficher(16710);assert(!kwapa.cible && kwapa.contenu.includes('[21,-21]'));
for(const id of [7044,7045,7393,18601,19163,19534]){
 const vue=await afficher(id);
 assert(!vue.cible && vue.contenu.includes(data.find(q=>q.etapes.some(e=>e.objectifs.some(o=>o.id===id))).aide));
}
for(const id of [3697,3698,3699,3700]) {const bateau=await afficher(id);assert(!bateau.cible && bateau.contenu.includes('Reste à bord'));}
for(const a of Object.values(read('acces_quetes')))for(const id of a.objectifs){
 const v=await afficher(id);
 assert.deepEqual([v.cible?.x,v.cible?.y,v.cible?.monde],[...a.entree,a.monde],"entrée "+id);
 assert(v.contenu.includes("Entrée") && v.contenu.includes("Salle intérieure"));
}
const sacs=await afficher(8445);assert.equal(sacs.cible.monde,13);
assert(await guide.evaluate(async()=>{
 const fiche=document.querySelector('.signalement-position[data-objectif="8445"]');
 if(!fiche)throw Error("Fiche absente");
 const ouverture=new Promise(resolve=>fiche.addEventListener("toggle",resolve,{once:true}));
 fiche.open=true;await ouverture;
 const texte=fiche.querySelector("textarea");
 const ok=["Quête 1502","Objectif 8445","Monde 13","[3,-4]"].every(t=>texte.value.includes(t));
 texte.value+="Exemple local";texte.dispatchEvent(new Event("input"));
 return ok && fiche.querySelector("summary").textContent.includes("brouillon");
}));
assert(await guide.evaluate(async()=>{
 const q=quetes[1502],s=suiviComplet(),o=q.etapes.flatMap(e=>e.objectifs).find(o=>o.id===8445);
 const ok=()=>JSON.parse(localStorage.getItem('carte-objectif'));
 for(const [i,p] of o.positions.entries()){
   if(ok()?.x!==p[0]||ok()?.y!==p[1])return false;
   if(i===0)await objectifFaitTouche();
   else await objectifFaitSurCarte({id:o.id,quete_id:q.id,perso:cle(),x:p[0],y:p[1]});
   await objectifFaitSurCarte({id:o.id,quete_id:q.id,perso:cle(),x:p[0],y:p[1]});
   if(s.faits.includes(o.id))return false;
   if(cibleDe(q,s,'Autre perso').x!==3)return false;
 }
 if(ok() || s.faits.includes(8445))return false;
 noterLieu(o,cle(),o.positions[1],false);await afficher();
 return ok().x===1 && ok().y===-3 && document.querySelectorAll('[aria-label^="Lieu visité"]:checked').length===3;
}));
const mil=await afficher(10336);assert(!mil.cible && mil.contenu.includes('Bonta'));
await guide.evaluate(()=>ecrireLocal("milice-"+cle(),"1"));
const choix=await afficher(10336);assert.equal(choix.cible.x,-25);assert.equal(choix.cible.y,33);
}
assert(await guide.evaluate(()=>{
 const o={id:100001,texte:"Aller voir Ganymède"},e={id:1,objectifs:[o]};
 const q={id:981,etapes:[e,{id:2,objectifs:[{...o,id:100002}]}]};
 const n=(window.__appelsRepliques||[]).length;
 blocReponse(q,e,o);
 return n===(window.__appelsRepliques||[]).length;
}));
// Notes de l'ancienne version, et distinction entre deux étapes du même PNJ.
assert(await guide.evaluate(()=>{
 const o={id:101001,texte:'Aller voir Ganymède'}, e={id:8,objectifs:[o]};
 const q={id:655,nom:'Test',etapes:[e]};
 localStorage.setItem('quete-reponses',JSON.stringify({101001:'Ancienne note'}));
 const lire=etape=>blocReponse(q,etape,o)?.querySelector('.rep-texte')?.textContent;
 if(lire(e)!=='Ancienne note')return false;
 const suite={id:9,objectifs:[o]};q.etapes.push(suite);
 if(lire(suite))return false;
 localStorage.setItem('quete-reponses',JSON.stringify({101001:'Ancienne note','655|8|101001|Ganymède':'Premier passage'}));
 return lire(e)==='Premier passage' && !lire(suite);
}));
const v=await afficher(1161);assert(v.contenu.includes('[-27,-31]'));assert.equal(v.cible.monde,1);
assert(await guide.evaluate(async()=>{
 const cible=JSON.parse(localStorage.getItem('carte-objectif'));
 await copierTrajetObjectif(cible.x,cible.y);
 const copie=window.__copie;
 await copierTrajetObjectif(null,0);
 await copierTrajetObjectif(1.2,0);
 if(copie!=='/travel -27,-31'||window.__copie!==copie)return false;
 await copierTrajetObjectif(0,-2);
 return window.__copie==='/travel 0,-2';
}));
const p=await page('index.html');
await p.evaluate(()=>{
 window.__alertesSauvegarde=['Copie de secours chargée pour progression.json.','Copie de secours chargée pour progression.json.'];
 window.__declencher('alerte-sauvegarde',null);
});
await p.locator('#alerte-sauvegarde p').first().waitFor({state:'visible'});
assert.equal(await p.locator('#alerte-sauvegarde p').count(),1);
await p.locator('#alerte-sauvegarde button').evaluate(b=>b.click());
assert.equal(await p.locator('#alerte-sauvegarde').count(),0);
console.log('Carte',await p.locator('.km-obj-pos').allTextContents());
assert((await p.locator('.km-obj-pos').allTextContents()).includes('[-27,-31]'));
const result=await p.evaluate(async()=>{
 const $=id=>document.getElementById(id);
 $('metier-choix').value='28';$('metier-niveau').value='1';await window.__metiers.afficher();
 if($('metier-choix').querySelector('[value="75"],[value="78"]'))throw Error("Temporis dans la liste classique");
 $('metier-choix').value="44";await window.__metiers.afficher();
 if(!$('metier-guide').querySelector('.atelier-fm button'))throw Error('Fiche FM');
 $('metier-choix').value="28";await window.__metiers.afficher();
 const zone=$('metier-guide'),avant=zone.querySelector('.principale');
 const form=zone.querySelector('details form');
 for(const i of form.querySelectorAll('input'))i.value=i.placeholder==='Stock'?'1':i.parentElement.textContent.includes('Blé')?'2':'100';
 form.requestSubmit();
 const montant=()=>zone.querySelector('.principale')?.textContent||'';
 if(!montant().includes("à dépenser 6 kamas"))throw Error("stock "+montant());
 const lot=zone.querySelector(".budget-metier select");lot.value="10";lot.dispatchEvent(new Event("change"));
 if(!montant().includes("à dépenser 78 kamas"))throw Error("lot");
 function serveur(nom){const f=zone.querySelector("details .budget-metier");f.querySelector("input").value=nom;f.requestSubmit();}
 serveur("Serveur B");
 if(montant())throw Error("prix mélangés");
 serveur("Par défaut");
 if(!montant().includes("78 kamas"))throw Error("profil perdu");
 const vente=zone.querySelector('.principale .atelier-marge input');
 vente.value='11';vente.dispatchEvent(new Event('input'));
 if(!zone.querySelector('.principale output').textContent.includes('30 kamas'))throw Error("Marge hors taxes sur le lot");
 const recherche=zone.querySelector('.atelier-filtre input');
 recherche.value='orge';recherche.dispatchEvent(new Event('input'));
 const palier=zone.querySelector('.atelier-filtre select');
 palier.value="20";palier.dispatchEvent(new Event("change"));
 if(!zone.querySelector(".metier-grille").textContent.includes("Pain aux Céréales")||$('metier-niveau').value!=="1")throw Error("Aperçu de recette");
 zone.querySelector('.atelier-filtre button').click();
 if(!montant().includes("78 kamas"))throw Error("Retour au palier");
 const duree=$('minu-duree');duree.value='1h30';duree.dispatchEvent(new Event("input"));
 if(!$('minu-apercu').textContent.includes('fin le'))throw Error("Aperçu minuteur");
 duree.value='';duree.dispatchEvent(new Event("input"));
 $('metier-niveau').value='25';await window.__metiers.afficher();
 if(!zone.querySelector('.metier-maintenant')?.textContent.includes('Pain aux Céréales') ||
    !zone.querySelector('.metier-phrase')?.textContent.includes("jusqu'au niveau 40") ||
    zone.querySelectorAll('.metier-parcours').length!==2)throw Error('Parcours métier historique');
 $('metier-niveau').value='1';await window.__metiers.afficher();
 await window.__forgemagie.ouvrir(2411);
 if(document.querySelectorAll('.fm-chance').length!==3 ||
    document.querySelectorAll('.fm-ligne').length!==5 ||
    !document.querySelector('.fm-tete')?.textContent.includes('Coiffe du Bouftou'))throw Error('Équipement historique');
 const mesures=document.querySelectorAll('#fm-conseil details input');
 if(mesures.length!==3)throw Error('mesures absentes');
 mesures[0].value='3';mesures[1].value='2';mesures[2].value='5';
 mesures[0].dispatchEvent(new Event('input'));
 if(!document.getElementById('fm-conseil').textContent.includes('5 réussites sur 10 (50 %)'))throw Error('fréquence');
 return [!!avant,zone.querySelector('.principale')?.textContent,document.querySelector('.fm-chances')?.textContent,$('chef-fin').options.length];
});
console.log(result,errors);assert(!result[0]&&result[1].includes('8 kamas')&&result[1].includes('Pain'));assert(result[2].includes('Taux réels inconnus'));assert(result[3]>1);
// Après rechargement, retrouver la note, les prix et les stocks du bon serveur.
await p.reload();
await p.waitForFunction(()=>window.__metiers?.afficher);
assert(await p.evaluate(async()=>{
 const $=id=>document.getElementById(id);
 $('metier-choix').value='28';$('metier-niveau').value='1';await window.__metiers.afficher();
 const notes=JSON.parse(localStorage.getItem('quete-reponses'));
 return notes[101001]==='Ancienne note' && notes['655|8|101001|Ganymède']==='Premier passage'
   && $('metier-guide').querySelector('.principale')?.textContent.includes('78 kamas');
}));
assert(await p.evaluate(async()=>{
 await window.__TAURI__.event.emit("temps-chef","Capture et lecture • 123 ms");
 await window.__TAURI__.event.emit("etat-chef","Chef absent");
 return document.getElementById("temps-chef").textContent.includes("123 ms") &&
   document.getElementById("etat-chef").textContent==="Chef absent";
}));
if(process.env.GITHUB_ACTIONS==='true'){
 const dossier=path.join(__dirname,'captures');
 fs.mkdirSync(dossier,{recursive:true});
 for(const [nom,vue] of [['guide',guide],['principal',p]])await vue.screenshot({path:path.join(dossier,nom+'.png')});
}
// Densité émulée dans Chromium, complément des contrôles natifs Windows.
for(const scale of [1,1.25,1.5]){
 const echelle=await browser.newContext({locale:'fr-FR',deviceScaleFactor:scale,
   viewport:{width:Math.floor(800/scale),height:Math.floor(740/scale)}});
 await echelle.route(/^https?:/,r=>r.abort());
 await echelle.addInitScript({content:'('+stub.trim()+')('+JSON.stringify(fixtures)+')'});
 const vue=await echelle.newPage();
 vue.on('pageerror',e=>errors.push(e.message));
 await vue.goto(pathToFileURL(path.resolve('ui','index.html')).href);
 await vue.waitForFunction(()=>window.__metiers?.afficher);
 assert.equal(await vue.evaluate(()=>window.devicePixelRatio),scale);
 assert(await vue.evaluate(()=>{
 for(const nom of ['accueil','carte','quetes','donjons','equipe','outils','reglages']){
   window.choisirOnglet(nom,false);
   const active=document.querySelector('#onglets [aria-selected=true]');
   if(active?.dataset.onglet!==nom || document.documentElement.scrollWidth>innerWidth+1)
     throw Error('navigation infernale '+nom+' '+innerWidth+' / '+document.documentElement.scrollWidth);
   if(nom==='accueil' && document.querySelectorAll('#quick button').length!==4)return false;
 }
 // Clic droit près de l'horloge : événements Tauri simulés, sans toucher au bureau.
 window.__declencher('ouvrir-onglet','reglages');
 if(document.body.dataset.onglet!=='reglages')throw Error('Paramètres du menu');
 window.choisirOnglet('equipe',false);
 window.__declencher('ouvrir-onglet','en-jeu');
 const overlays=document.getElementById('section-en-jeu');
 if(document.body.dataset.onglet!=='reglages'||overlays.classList.contains('replie')||
    !overlays.getClientRects().length||!document.getElementById('barre').getClientRects().length)
   throw Error('Sélection des overlays depuis le menu');
 const visited=new Set();
 for(const tab of ['equipe','quetes','donjons','outils','reglages','carte']){
   window.choisirOnglet(tab,false);
   const panel=document.querySelector('.panneau:not([hidden])');
   for(const sec of panel.querySelectorAll(':scope > section')){
     window.ouvrirRubrique(sec.id);
     if(!sec.getClientRects().length || sec.classList.contains('replie'))throw Error(sec.id);
     // Mesurer chaque rubrique ouverte, y compris les grilles internes.
     // Un champ long ne doit jamais comprimer les libellés lettre par lettre.
     for(const label of sec.querySelectorAll('.reglages > label')){
       if(!label.getClientRects().length) continue;
       if(label.clientWidth < 110 || label.scrollWidth > label.clientWidth+2)
         throw Error('Largeur du libellé '+sec.id+' '+label.clientWidth+' à '+innerWidth);
     }
     if(sec.id==='section-affichage'){
       const compact=document.querySelector('#overlay-compact').parentElement;
       if(compact.offsetHeight>60 || !compact.offsetWidth || sec.scrollWidth>sec.clientWidth+2)
         throw Error('Overlay compact illisible à '+innerWidth);
     }
     for(const el of sec.querySelectorAll('.form-field,.mixeur-persos,.donjons-barre,.minu-form,.km-barre,.calc-ligne,.temps-ligne,.liste-boutons')){
       if(el.clientWidth && el.scrollWidth>el.clientWidth+3)throw Error('Débordement '+sec.id+' '+el.className+' à '+innerWidth);
     }
     visited.add(sec.id);
   }
 }
 if(visited.size!==document.querySelectorAll('.panneau > section').length)return false;
 window.choisirOnglet('quetes',false);
 window.ouvrirRubrique('section-dofus');
 const query=document.getElementById('guide-query');
 const first=document.querySelector('.dofus-titre strong');
 if(first){
   query.value=first.textContent.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   query.dispatchEvent(new Event('input'));
   if(first.closest('article').hidden)throw Error('Recherche sans accents');
 }
 query.value='zz-aucune-correspondance-zz';query.dispatchEvent(new Event('input'));
 if(document.querySelector('#dofus-liste .dofus-carte:not([hidden])'))throw Error('Filtre des Dofus');
 query.value='';query.dispatchEvent(new Event('input'));
 if(document.querySelector('#dofus-liste .dofus-carte[hidden]'))throw Error('Réinitialisation du filtre');
 window.choisirOnglet('combat',false);
 if(document.body.dataset.onglet!=='equipe'||!document.querySelector('#section-combat').getClientRects().length)return false;
 const chef=document.querySelector(".retour-chef");
 for(let e=chef;e && e!==document.body;e=e.parentElement){e.hidden=false;e.classList.remove("replie");if(getComputedStyle(e).display==="none")e.style.display="block";}
 const r=chef.getBoundingClientRect(),select=chef.querySelector("select").getBoundingClientRect(),note=chef.querySelector(".note").getBoundingClientRect();
 return r.width>0 && select.right<=r.right+1 && note.top>=select.bottom-1;
 }),"chef "+scale);
 await echelle.close();
}
// Compatibilité des fenêtres historiques sans actions clavier ou souris.
assert.equal(await p.locator('#son-actif').count(),0);
assert.equal(await p.locator('.onglet').count(),6);
for (const file of ["alerte.html","pl.html","barre.html","vignettes.html","carte.html","chasse.html","recherche.html"]) {
 const fenetre=await page(file);
 assert(await fenetre.evaluate(()=>!!document.body?.children.length),file);
 assert(await fenetre.evaluate(()=>Array.from(document.styleSheets).some(s=>s.href?.endsWith('/overlays.css')) && getComputedStyle(document.querySelector('#cadre')).backgroundImage.includes('linear-gradient')),file);
 if(['pl.html','chasse.html','carte.html'].includes(file)){
   await fenetre.setViewportSize({width:300,height:440});
   for(const compact of [false,true]){
     await fenetre.evaluate(c=>document.documentElement.classList.toggle('overlay-compact',c),compact);
     assert(await fenetre.evaluate(()=>Array.from(document.querySelectorAll('header button,.km-texte,.km-pos')).every(b=>{
       const r=b.getBoundingClientRect();
       return r.left>=0 && r.right<=innerWidth && r.width>0 && (!b.matches('.km-texte') || r.width>=140);
     })),file+' à 300 px, compact='+compact);
   }
 }
 if(file==='pl.html'){
   await fenetre.setViewportSize({width:320,height:550});
   await fenetre.evaluate(()=>{
     onglet='combats';
     carnet.session={nom:'Session test',prix:50000,combats:2,clients:[
       {id:1,nom:'Luna',achetes:3,faits:2,paye:150000,present:true},
       {id:2,nom:'Nox',achetes:8,faits:1,paye:0,present:true},
       {id:3,nom:'Aube',achetes:2,faits:2,paye:0,present:false}]};
     afficher();
   });
   const initial=await fenetre.evaluate(()=>JSON.stringify(carnet));
   await fenetre.locator('.pl-pilotage button').nth(1).click();
   assert.equal(await fenetre.locator('.ligne-bloc:visible').count(),2);
   assert((await fenetre.locator('#contenu').innerText()).includes('1 en groupe hors filtre'));
   await fenetre.locator('.pl-recherche').fill('NOX');
   assert.equal(await fenetre.locator('.ligne-bloc:visible .l-nom').innerText(),'Nox');
   assert.equal(await fenetre.evaluate(()=>JSON.stringify(carnet)),initial);
   assert(await fenetre.evaluate(()=>document.querySelector('#contenu').scrollWidth<=document.querySelector('#contenu').clientWidth+1));
 }
 if(file==='carte.html'){
   const signal=fenetre.locator('.km-pos');
   await fenetre.waitForFunction(()=>document.querySelector('.km-pos')?.dataset.etat==='rien');
   assert.equal(await signal.evaluate(b=>getComputedStyle(b).animationName),'none');
   await fenetre.evaluate(()=>window.__declencher('position-joueur',{x:1,y:2,monde:1,fiable:true,source:'ecran',perso:'Cra'}));
   await fenetre.waitForFunction(()=>document.querySelector('.km-pos').dataset.etat==='ok');
   const tailles = await fenetre.evaluate(()=>{
     const canvas=document.querySelector('.km-vue canvas');
     const signal=visible=>window.__declencher('visibilite-carte',visible);
     const original=window.setTimeout, annuler=window.clearTimeout;
     let rappel;
     try {
       window.setTimeout=(f,ms,...a)=>{if(ms!==30000)return original(f,ms,...a); rappel=f;return -5;};
       window.clearTimeout=id=>{if(id===-5)rappel=undefined;else annuler(id);};
       signal(false);signal(true);
       const retourRapide=!rappel && canvas.width>0;
       signal(false);rappel();
       const vide=canvas.width===0 && canvas.height===0;
       window.__declencher('position-joueur',{x:3,y:4,monde:1,fiable:true,source:'ecran',perso:'Cra'});
       const repos=canvas.width===0;
       signal(true);
       return [retourRapide,vide,repos,canvas.width>0,document.querySelector('#carte').__carte.etat().joueur.x];
     } finally {window.setTimeout=original;window.clearTimeout=annuler;}
   });
   assert.deepEqual(tailles,[true,true,true,true,3]);
 }
 if(file==='barre.html'){
   assert.deepEqual(await fenetre.locator('#outils button').evaluateAll(bs=>bs.map(b=>b.id)),
    ['b-carte','b-quetes','b-chasse','b-pl','b-son','b-kompagnon','b-donjon','b-etat','b-sens']);
   assert(await fenetre.locator('#b-donjon').isDisabled());
   await fenetre.evaluate(()=>window.__declencher('donjon-detecte',{nom:'Test',suggere:true}));
   assert.equal(await fenetre.locator('#b-donjon.suggere').evaluate(b=>getComputedStyle(b).animationName),'none');
 }
}
// Même cycle que les contrôles historiques, avec un installateur factice.
// Chaque fenêtre a son propre profil. Les requêtes réseau sont bloquées.
await Promise.all([
 ['automatique',{},1],
 ['désactivée',{__majAuto:false},0],
 ['après redémarrage',{__apresMaj:true},0],
 ['sans archive',{__majManuelle:true},0],
 ['version restaurée',{__majAutoSauf:'0.37'},0],
].map(async ([nom,options,attendu])=>{
 const profil=await browser.newContext({locale:'fr-FR',serviceWorkers:'block'});
 try{
  await profil.route(/^https?:/,r=>r.abort());
  const config=JSON.stringify({__majAuto:true,...options});
  await profil.addInitScript({content:'Object.assign(window,'+config+');('+stub.trim()+')('+JSON.stringify(fixtures)+')'});
  const fen=await profil.newPage();
  fen.on('pageerror',e=>errors.push(nom+' '+e.message));
  await fen.goto(pathToFileURL(path.resolve('ui','index.html')).href);
  await fen.waitForFunction(()=>window.__appels?.some(([cmd])=>cmd==='verifier_maj'));
  const total=()=>fen.evaluate(()=>window.__appels.filter(([cmd])=>cmd==='installer_maj').length);
  await fen.waitForTimeout(500);
  assert.equal(await total(),0,nom+' avant échéance');
  assert.equal((await fen.textContent('#banniere-maj')).includes('installation automatique dans'),!!attendu,nom);
  await fen.waitForTimeout(5500);
  assert.equal(await total(),attendu,nom+' après échéance');
  if(attendu)assert((await fen.textContent('#banniere-maj')).includes('redémarre'));
 }finally{await profil.close()}
}));
// Le contexte est fictif et hors réseau. Aucun événement envoyé au jeu.
const planner = await page("guide.html");
await planner.setViewportSize({width:300,height:500});
const testPlan = async () => planner.evaluate(async () => {
  for (const [id,monde,x] of [[9001,1,2],[9002,1,2],[9003,2,2],[9004,null,null],[9005,1,8]]) {
    quetes[id] = {id,nom:"Essai "+id,etapes:[{objectifs:[{id:id+50000,texte:"Repère",x,y:5,monde}]}]};
  }
  await window.actualiserPlan();
});
await planner.evaluate(() => {
  perso = "Plan A";
  localStorage.setItem("plan-v1/Plan A",JSON.stringify({ids:[9001,9002,9003,9004,9005]}));
});
await testPlan();
const planState = () => planner.evaluate(() => JSON.parse(localStorage.getItem("carte-plan-v1"))?.pins.map(p=>[p.monde,p.x,p.y]) || []);
assert.deepEqual(await planState(),[[1,2,5],[1,8,5],[2,2,5]]);
const planBefore = await planner.evaluate(() => JSON.stringify(progression));
await planner.evaluate(async () => { document.querySelector("#plan").showModal(); await window.actualiserPlan(); });
assert.equal(await planner.locator("#plan-list section").count(),3);
assert.equal(await planner.locator("#plan-list .plan-row").count(),5);
assert(await planner.evaluate(()=>document.querySelector("#plan").scrollWidth <= document.querySelector("#plan").clientWidth+1));
await planner.evaluate(async () => {
  document.querySelector('#plan-list button[title="Descendre cet arrêt"]').onclick();
  await window.actualiserPlan();
});
assert.deepEqual(await planState(),[[1,8,5],[1,2,5],[2,2,5]]);
await planner.evaluate(async () => {
  document.querySelector('#plan-list button[title="Masquer pour cette session"]').onclick();
  await window.actualiserPlan();
});
assert.equal((await planState()).length,2);
await planner.evaluate(async () => { perso="Plan B"; await window.actualiserPlan(); });
assert.deepEqual(await planState(),[]);
await planner.evaluate(async () => { perso="Plan A"; await window.actualiserPlan(); });
assert.equal((await planState()).length,2);
assert.equal(await planner.evaluate(() => JSON.stringify(progression)),planBefore);
await planner.reload();
await planner.waitForFunction(()=>document.querySelector("#perso").textContent==="Cra");
await planner.evaluate(()=>{perso="Plan A"});
await testPlan();
assert.deepEqual(await planState(),[[1,8,5],[1,2,5],[2,2,5]]);
const mapPlan = await page("carte.html");
assert.equal(await mapPlan.locator(".km-plan button").count(),3);
await planner.evaluate(async () => {
  progression["Plan A"]={faits:[59001,59002]};
  await window.actualiserPlan();
});
assert.deepEqual(await planState(),[[1,8,5],[2,2,5]]);
// La zone au départ prime sur une case voisine située dans une autre zone.
await planner.evaluate(async () => {
  const fixtures = [[9101,1,2],[9102,1,3],[9103,1,-2],[9104,2,2],[9105,null,null]];
  for (const [id,monde,x] of fixtures) {
    const o={id,texte:"Arrêt",monde,x,y:-18};
    if(id===9101) Object.assign(o,{origine:"acces",indice:"Entrée par les escaliers"});
    if(id===9105) Object.assign(o,{variable:true,via_temple:true,indice:"Temple de classe"});
    quetes[id]={id,nom:"Zone "+id,etapes:[{objectifs:[o]}]};
  }
  localStorage.setItem("plan-v1/Plan A",JSON.stringify({ids:fixtures.map(a=>a[0])}));
  document.querySelector("#plan").showModal();
  await window.actualiserPlan();
});
assert.deepEqual(await planState(),[[1,2,-18],[1,3,-18],[1,-2,-18],[2,2,-18]]);
await planner.evaluate(async () => {
  document.querySelector('#plan button[aria-label="Par zone"]').onclick();
  await window.actualiserPlan();
});
assert.deepEqual(await planState(),[[1,2,-18],[1,-2,-18],[1,3,-18],[2,2,-18]]);
assert.equal(await planner.locator("#plan .plan-zone").count(),3);
assert.equal(await planner.locator("#plan .plan-access").textContent(),"Entrée par les escaliers");
assert((await planner.locator("#plan-list").textContent()).includes("Temple de classe"));
await planner.evaluate(()=>{localStorage.removeItem("plan-v1/Plan A");localStorage.removeItem("carte-plan-v1")});
await mapPlan.close();
// Sans fond de carte, les arrêts restent disponibles et les mondes séparés.
await planner.reload();
await planner.waitForFunction(()=>document.querySelector("#perso").textContent==="Cra");
await planner.evaluate(() => {
  window.__carteHorsLigne = true;
  perso = "Plan A";
  localStorage.setItem("plan-v1/Plan A", JSON.stringify({ids:[9001,9003,9005],byZone:true}));
});
await testPlan();
assert.deepEqual(await planState(),[[1,2,5],[1,8,5],[2,2,5]]);
assert((await planner.textContent("#plan-list")).includes("Zones indisponibles"));
await planner.evaluate(()=>{localStorage.removeItem("plan-v1/Plan A");localStorage.removeItem("carte-plan-v1")});
// Accès isolés, niveau réel et ordre des étapes indépendants de la page consultée.
await planner.evaluate(async()=>{
  perso="Filtre A";
  const quest={id:9500,nom:"Essai accès",prerequis:{niveau:40,quetes:[9511],au_choix:[[9512,9513],[9514,9515]]},
    etapes:[{objectifs:[{id:9501,texte:"Avant",x:1,y:2,monde:1}]},{objectifs:[{id:9502,texte:"Après",x:4,y:5,monde:1}]}]};
  quetes[9500]=quest;
  progression[perso]={quete:{id:9500},etape:1,faits:[],terminees:[9511,9513]};
  localStorage.setItem("plan-v1/"+perso,JSON.stringify({ids:[9500],order:[]}));
  document.querySelector("#plan").showModal();
  await window.actualiserPlan();
});
assert.deepEqual(await planState(),[]);
assert.match(await planner.textContent("#plan-list"),/9514 ou Quête 9515/);
const niveau=async value=>planner.evaluate(async v=>{
  document.querySelector("#plan-level").value=v;
  document.querySelector("#plan-level-form").requestSubmit();
  await window.actualiserPlan();
},value);
await niveau(39);
assert.deepEqual(await planState(),[]);
assert.equal(await planner.locator("#plan-list button[title^='Déjà acceptée']").count(),0);
await niveau(40);
assert.deepEqual(await planState(),[]);
await planner.evaluate(async()=>{suivi().terminees.push(9514);await window.actualiserPlan();});
assert.deepEqual(await planState(),[[1,1,2]]);
await planner.evaluate(async()=>{suivi().faits.push(9501);await window.actualiserPlan();});
assert.deepEqual(await planState(),[[1,4,5]]);
await planner.evaluate(async()=>{quetes[9500].objets=[[123,1]];await window.actualiserPlan();});
assert.deepEqual(await planState(),[]);
const confirmPlan = async prefix=>planner.evaluate(async label=>{
  document.querySelector('#plan-list button[title^="'+label+'"]').onclick();
  await window.actualiserPlan();
},prefix);
const unchanged=await planner.evaluate(()=>JSON.stringify(progression));
await confirmPlan("Déjà acceptée");
assert.deepEqual(await planState(),[[1,4,5]]);
await planner.evaluate(async()=>{
  perso="Filtre B";
  localStorage.setItem("plan-v1/"+perso,JSON.stringify({ids:[9500],order:[]}));
  await window.actualiserPlan();
});
assert.equal(await planner.inputValue("#plan-level"),"");
assert.deepEqual(await planState(),[]);
await planner.evaluate(async()=>{perso="Filtre A";await window.actualiserPlan();});
assert.equal(await planner.inputValue("#plan-level"),"40");
assert.deepEqual(await planState(),[[1,4,5]]);
await confirmPlan("Annuler la confirmation");
assert.deepEqual(await planState(),[]);
assert.equal(await planner.evaluate(()=>JSON.stringify(progression)),unchanged);
await planner.evaluate(async()=>{quetes[9500].objets=[];quetes[9500].acces_a_confirmer=true;await window.actualiserPlan();});
assert.deepEqual(await planState(),[]);
await planner.evaluate(async()=>{suivi().terminees.push(9500);await window.actualiserPlan();});
assert.deepEqual(await planState(),[]);
assert.match(await planner.textContent("#plan-list"),/Terminée/);
assert(await planner.evaluate(()=>document.querySelector("#plan").scrollWidth<=document.querySelector("#plan").clientWidth+1));
await planner.close();
// Transfert de profil dans un contexte isolé sans fichier ni redémarrage réel.
const transfer = await browser.newContext({locale:"fr-FR",viewport:{width:560,height:670}});
try {
  await transfer.route(/^https?:/,r=>r.abort());
  await transfer.addInitScript({content:'('+stub.trim()+')('+JSON.stringify(fixtures)+')'});
  await transfer.addInitScript(() => {
    window.localStorage.setItem("plan-v1/Cra",JSON.stringify({ids:[10],order:[]}));
    window.localStorage.setItem("carte-objectif-fait","interdit");
    window.localStorage.setItem("metier-stock/A","{}");
    window.localStorage.setItem("metier-prix-v1/B",'{"1":0}');
  });
  const pr=await transfer.newPage();
  pr.on("pageerror",e=>errors.push(e.message));
  await pr.goto(pathToFileURL(path.resolve("ui","index.html")).href);
  await pr.evaluate(()=>{
    const real=window.__TAURI__.core.invoke;
    window.__copies=[];
    window.__TAURI__.core.invoke=async (name,a)=>{
      if(name==="profil_bilan")return {version:"test",normaux:4,secours:1,erreurs:0,copies:2};
      if(name==="profil_lire")return {version:1,format:"Kompagnon",reglages:{persos:[{nom:"Cra"}]},fichiers:{"progression.json":{Cra:{faits:[2]}}},outils:a.outils};
      if(name==="profil_exporter"){window.__copies.push(a);return "copie.json"}
      if(name==="profil_verifier")return;
      if(name==="profil_importer"){if(!window.__succes)throw Error("échec simulé");window.__importe=a.profil;return}
      return real(name,a);
    };
  });
  await pr.evaluate(()=>document.querySelector("#profil-refresh").onclick());
  assert((await pr.textContent("#profil-bilan")).includes("Secours utilisés • 1"));
  assert(!(await pr.textContent("#profil-bilan")).includes("Cra"));
  const exporte=await pr.evaluate(async()=>{await document.querySelector("#profil-export").onclick();return window.__copies[0].profil});
  assert.equal(exporte.outils["carte-objectif-fait"],undefined);
  assert.equal(exporte.outils["metier-prix-v1/B"],'{"1":0}');
  const nouveau=structuredClone(exporte);
  nouveau.outils={"plan-v1/Eni":JSON.stringify({ids:[12],order:[]})};
  nouveau.fichiers["progression.json"].Eni={faits:[3]};
  const charger=async contenu=>pr.evaluate(async text=>{
    const f=document.querySelector("#profil-file");
    const dt=new DataTransfer();
    dt.items.add(new File([text],"profil.json",{type:"application/json"}));
    f.files=dt.files;
    await f.onchange();
    return !document.querySelector("#profil-preview").hidden;
  },contenu);
  assert.equal(await charger("{"),false);
  assert.equal(await charger(JSON.stringify({...nouveau,version:99})),false);
  assert.equal(await charger(JSON.stringify({...nouveau,outils:{"carte-objectif-fait":"{}"}})),false);
  assert.equal(await charger(JSON.stringify(nouveau)),true);
  assert((await pr.textContent("#profil-summary")).includes("Eni"));
  const apply=()=>pr.evaluate(()=>document.querySelector("#profil-apply").onclick());
  await apply();
  assert.equal(await pr.evaluate(()=>localStorage.getItem("plan-v1/Cra")),exporte.outils["plan-v1/Cra"]);
  assert.equal(await pr.evaluate(()=>localStorage.getItem("plan-v1/Eni")),null);
  await pr.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(k==="plan-v1/Eni"){ Storage.prototype.setItem=set;throw Error("Quota simulé"); }
      return set.call(this,k,v);
    };
  });
  await apply();
  assert.equal(await pr.evaluate(()=>localStorage.getItem("plan-v1/Cra")),exporte.outils["plan-v1/Cra"]);
  assert.equal(await pr.evaluate(()=>localStorage.getItem("metier-prix-v1/B")),'{"1":0}');
  await pr.evaluate(()=>{window.__succes=true});
  await apply();
  assert.equal(await pr.evaluate(()=>localStorage.getItem("plan-v1/Eni")),nouveau.outils["plan-v1/Eni"]);
  assert.equal(await pr.evaluate(()=>localStorage.getItem("carte-objectif-fait")),"interdit");
  assert.equal(await pr.evaluate(()=>window.__copies.at(-1).secours),true);
  assert.deepEqual(await pr.evaluate(()=>window.__importe),nouveau);
} finally { await transfer.close(); }
assert.deepEqual(errors,[]);
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
