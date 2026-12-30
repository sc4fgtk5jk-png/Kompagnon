// Rapproche le relevé de recherches (URLs et nombres, aucun texte de guide)
// du catalogue local. Aucune suggestion n'est chargée dans l'application.
const fs=require('node:fs'),assert=require('node:assert/strict');
const index=require('../audit-cache/index-web.json'),registre=require('../src-tauri/src/reperes_quetes.json');
const rows=[['quête','nom','objectif','intitulé','état','cartes intégrées','liens vérifiés ou à relire','sites avec mots communs','coordonnées à vérifier (hors application)']];
const vus=new Set();
for(const [q,{n,docs,hits}] of Object.entries(index)){
 assert(docs.length);
 for(const [id,[label,matches]] of Object.entries(hits)){
  assert(!vus.has(id));vus.add(id);
  const r=registre[id],sites=new Set(),points=new Map(),urls=[];
  for(const [k,score,coords] of matches.sort((a,b)=>b[1]-a[1])){
   const u=docs[k],h=new URL(u).hostname.replace(/^www\./,'');
   if(!sites.has(h))urls.push(u);sites.add(h);
   if(coords.length!==1)continue;
   const c=coords[0];if(!points.has(c))points.set(c,new Set());points.get(c).add(h);
  }
  const pistes=[...points].filter(([,h])=>h.size>=2).map(([c])=>'['+c+']');
  const etat=r?(r.variable?'Sans trajet unique':r.camp?'Choix du camp':'Position intégrée'):
   pistes.length?'Concordance textuelle à contrôler':matches.length?'À lire en contexte':'Sans correspondance précise';
  rows.push([q,n,id,label,etat,r?.cartes?.map(c=>'['+c+']').join(' '),
   (r?.sources||[...new Set([...urls,...docs])].slice(0,4)).join(' '),sites.size,r?'':pistes.join(' ')]);
 }
}
for(const id in registre)assert(vus.has(id));
const total={};for(const row of rows.slice(1))total[row[4]]=(total[row[4]]||0)+1;
console.log(Object.keys(index).length,vus.size,total);
fs.writeFileSync('recherches-web.csv','\ufeff'+rows.map(row=>row.map(x=>'"'+String(x??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n'));

const anomalies=require('../audit-cache/anomalies-web.json');
const entrees=require('../src-tauri/src/acces_quetes.json');
const fiches=require('../audit-cache/fiches.json');
const objectifs=new Map(fiches.flatMap(q=>q.etapes.flatMap(e=>e.objectifs.map(o=>[o.id,o]))));
const mondes=new Map(require('../src-tauri/src/mondes_quetes.json').flatMap(r=>r.objectifs.map(id=>[id,r])));
const csv=[['quête','nom','objectif','source du signalement','traitement','liens vérifiés ou à relire']];
for(const a of anomalies){
 const r=registre[a.objectif],entree=entrees[a.carteId||0];
 const correction=entree?.objectifs.includes(+a.objectif)?entree:null;
 const bord=+a.quete===612 && [3697,3698,3699,3700].includes(+a.objectif);
 const o=objectifs.get(+a.objectif);
 assert(o,'Objectif absent du relevé '+a.objectif);
 const traitement=o.variable?'Sans trajet sur la carte':o.origine==='jeu'&&o.monde?'Coordonnées directes et monde vérifié':'À examiner';
 const statut=bord?'Traversée à bord':correction?'Accès extérieur vérifié':r?.variable?'Sans trajet unique':r?'Position intégrée':traitement;
 csv.push([a.quete,a.nom,a.objectif,a.motif,statut,((bord && require("../src-tauri/src/aides_quetes.json")[612].sources)||correction?.sources||r?.sources||mondes.get(+a.objectif)?.sources||a.liens).join(' ')]);
}
fs.writeFileSync('anomalies-web.csv','\ufeff'+csv.map(row=>row.map(x=>'"'+x.replaceAll('"','""')+'"').join(';')).join('\r\n'));
