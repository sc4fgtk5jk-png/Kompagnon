const fs=require('fs'), assert=require('node:assert/strict');
const fiches=require('../audit-cache/fiches.json'), maps=new Map(require('../audit-cache/cartes.json').map(m=>[m.id,m]));
const sources=Array.from({length:Math.ceil(fiches.length/50)},(_,i)=>require('../audit-cache/q'+i+'.json').data).flat();
const stats={quetes:fiches.length,objectifs:0,avant:0,jeu:0,recoupee:0,guide:0,acces:0,camp:0,milice:0,conflit:0,horsAtlas:0,variable:0,inconnu:0,mondeInconnu:0,carteIntrouvable:0,zeroAvant:0,zeroApres:0,zeroAvecDepart:0};
const acces=require('../src-tauri/src/acces_quetes.json');
const reperes=require('../src-tauri/src/reperes_quetes.json');
const mondes=new Map();
for(const r of require('../src-tauri/src/mondes_quetes.json')){
 assert(new Set(r.sources.map(s=>new URL(s).hostname.replace(/^www\./,''))).size>=2);
 assert(require('../src-tauri/src/atlas.json')[r.position]?.includes(r.monde));
 for(const id of r.objectifs){assert(!mondes.has(id));mondes.set(id,r)}
}
const temples=require('../src-tauri/src/passages_temple.json');
const passages=new Set(Object.values(temples).flatMap(t=>t.objectifs));
const vus=new Set();
const registre=require('../src-tauri/src/cartes_recoupees.json').objectifs;
for(const r of Object.values(registre))assert(new Set(r.sources.map(s=>new URL(s).hostname)).size>=2);
const csv=[['quete','nom','etape','objectif','texte','statut','x','y','monde','carteId','carteX','carteY','origine','autres','depart','coordonnées directes','mondes possibles','recoupement']],zero=[];
assert.equal(sources.length,fiches.length);
for(const [i,q] of fiches.entries()){
 const raw=sources[i];assert.equal(q.id,raw.id);
 for(const id of raw.stepIds)assert(raw.steps.some(e=>e.id===id));
 for(const e of raw.steps)for(const id of e.objectiveIds)assert(e.objectives.some(o=>o.id===id));
 const os=new Map(raw.steps.flatMap(e=>e.objectives.map(o=>[o.id,o])));
 let avant=0,apres=0;
 for(const e of q.etapes)for(const o of e.objectifs){
 const src=os.get(o.id), mid=src.mapId||Number(src.text.fr.match(/\{map,(\d+)\}/)?.[1]||0), m=maps.get(mid);
 const etat=o.conflit?'conflit':o.hors_atlas?'horsAtlas':o.x!=null?o.origine:o.camp?'camp':o.milice?'milice':o.variable?'variable':'inconnu';
 const entree=acces[mid];
 if(o.via_temple){
  assert(temples[mid]?.objectifs.includes(o.id)&&passages.delete(o.id));
  assert(o.variable && o.x==null && o.monde==null && !o.mondes_possibles.length);
  assert.deepEqual([m.posX,m.posY],temples[mid].salle);
 }
 if(o.origine==='acces'){
   assert(entree.objectifs.includes(o.id));
   assert.deepEqual([o.x,o.y,o.monde],[...entree.entree,entree.monde]);
   assert(require('../src-tauri/src/atlas.json')[entree.entree].includes(o.monde));
   assert(new Set(entree.sources.map(u=>new URL(u).hostname)).size>=2);
 }
 const monde=mondes.get(o.id);
 if(monde){
   assert.deepEqual([q.id,o.x,o.y,o.monde],[monde.quete,...monde.position,monde.monde],String(o.id));
   mondes.delete(o.id);
 }
 const r=reperes[o.id];
 if(r){
   assert.equal(q.id,r.quete);vus.add(o.id);
   assert(new Set(r.sources.map(s=>new URL(s).hostname.replace(/^www\./,''))).size>=2);
   if(r.camp){assert(o.camp && o.x==null);assert.deepEqual(o.positions,r.cartes);for(const c of r.cartes)assert(require("../src-tauri/src/atlas.json")[c]?.includes(1))}
   else if(r.variable){assert(o.variable && !o.x && r.note && !r.cartes)}
   else{
     assert.deepEqual([o.x,o.y],r.cartes[0]);assert.equal(o.monde,r.monde);
     for(const c of r.cartes)assert(require('../src-tauri/src/atlas.json')[c]?.includes(r.monde));
     if(r.cartes.length>1)assert.deepEqual(o.positions,r.cartes);
   }
 }
 stats.objectifs++;stats[etat]++;
 assert.equal(o.x===null,o.y===null);
 if(src.coords||src.map||maps.has(src.mapId)||(o.origine==='guide'&&!r&&!require('../src-tauri/src/positions_connues.json')._sources_2026_12_28[o.id]))avant++;
 if(mid&&!m)stats.carteIntrouvable++;
 if(o.milice||o.camp)apres++;if(o.x!==null&&!o.conflit&&!o.hors_atlas){apres++;if(!o.monde)stats.mondeInconnu++;}
 if(src.map&&m)assert.deepEqual([src.map.posX,src.map.posY,src.map.worldMap],[m.posX,m.posY,m.worldMap]);
 csv.push([q.id,q.nom,e.id,o.id,src.text.fr,etat,o.x,o.y,o.monde,mid||'',m?.posX,m?.posY,o.origine,JSON.stringify(o.positions),JSON.stringify(q.departs),JSON.stringify(src.coords),JSON.stringify(o.mondes_possibles),((o.via_temple&&temples[mid].sources)||monde?.sources||r?.sources||(o.origine==="acces"&&entree.sources)||registre[o.id]?.sources||require("../src-tauri/src/positions_connues.json")._sources_2026_12_28[o.id]||[]).join(" ")]);
 }
 stats.avant+=avant;if(!avant)stats.zeroAvant++;
 if(!apres){
   stats.zeroApres++;
   if(q.departs.length)stats.zeroAvecDepart++;
   const objectifs=q.etapes.flatMap(e=>e.objectifs);
   const inconnus=objectifs.filter(o=>!o.variable&&!o.hors_atlas&&!o.conflit&&!o.milice&&!o.camp&&o.x==null);
   const statut=objectifs.some(o=>o.hors_atlas||o.conflit)?'Coordonnées à vérifier':
     inconnus.length?'À documenter':'Sans position fixe';
   const sources=require('../src-tauri/src/aides_quetes.json')[q.id]?.sources||[];
   zero.push([q.id,q.nom,JSON.stringify(q.departs),objectifs.map(o=>o.id).join(','),statut,
     inconnus.map(o=>o.id).join(','),q.aide||'',sources.join(' ')]);
 }
}
assert.equal(vus.size,Object.keys(reperes).length);
assert.equal(passages.size,0,'Objectifs de temple non traités');
assert.equal(mondes.size,0,'Objectifs de monde absents');
stats.exploitables=stats.acces+stats.jeu+stats.guide+stats.recoupee;
stats.cartographiables=stats.exploitables-stats.mondeInconnu;
assert.equal(stats.exploitables+stats.horsAtlas+stats.camp+stats.milice+stats.variable+stats.inconnu+stats.conflit,stats.objectifs);
function sauver(f,rows){fs.writeFileSync(f,'\ufeff'+rows.map(row=>row.map(x=>'"'+String(x??'').replaceAll('"','""')+'"').join(';')).join('\r\n'))}
sauver('audit-positions.csv',csv);sauver('sans-destination.csv',[['id','quête','départs','objectifs','statut','objectifs inconnus','aide','sources'],...zero]);
fs.writeFileSync('couverture.json',JSON.stringify(stats,null,2));console.log(stats);

// Une carte absente et une coordonnée hors atlas peuvent concerner le même objectif.
const controles=[['motif',...csv[0],'traitement']];
for(const ligne of csv.slice(1)){
 const [,,,,,etat,,,,id,x]=ligne;
 const motifs=[];
 if(etat==='horsAtlas')motifs.push('hors atlas');
 if(id && x==null)motifs.push('carte absente');
 if(motifs.length){
   const traitement=etat==='variable'?'Sans trajet sur la carte':
    etat==='jeu'&&ligne[8]?'Coordonnées directes et monde vérifié':
    etat==='guide'&&ligne[8]?'Repère de remplacement vérifié':'À examiner';
   controles.push([motifs.join(' + '),...ligne,traitement]);
 }
}
assert.equal(controles.slice(1).filter(r=>r[0].includes('carte absente')).length,stats.carteIntrouvable);
assert.equal(controles.slice(1).filter(r=>r[0].includes('hors atlas')).length,stats.horsAtlas);
sauver('cartes-a-verifier.csv',controles);
console.log('Objectifs à revoir sans doublon',controles.length-1);
