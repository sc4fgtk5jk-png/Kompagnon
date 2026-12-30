// Index de coordonnées des cartes publiques DofusDB, licence LPNC-IA 1.0.
const fs=require('fs'),{execFileSync}=require('child_process');
fs.mkdirSync('audit-cache',{recursive:true});
function liste(nom,champs,filtre=''){
 const ids=new Map();let total;
 do{
  const path='audit-cache/'+nom+ids.size+'.json';
  if(!fs.existsSync(path)||process.argv.includes('--refresh')){
   const url='https://api.dofusdb.fr/'+nom+'?$limit=50&$skip='+ids.size+'&$sort[id]=1&'+champs.map((c,i)=>'$select['+i+']='+c).join('&')+filtre;
   const data=execFileSync('curl.exe',['-gfsSL','--retry','3',url]);
   JSON.parse(data);fs.writeFileSync(path,data);
  }
  const r=JSON.parse(fs.readFileSync(path));total??=r.total;
  if(r.skip!==ids.size||r.total!==total||!r.data.length)throw Error('Pagination '+nom);
  for(const m of r.data){if(ids.has(m.id))throw Error('doublon');ids.set(m.id,m)}
 }while(ids.size<total);
 return [...ids.values()];
}
const cartes=liste('map-positions',['id','posX','posY','worldMap'],'&worldMap[$gt]=0');
const atlas={};
for(const m of cartes){
 const k=[m.posX,m.posY].join(',');
 if(![m.posX,m.posY,m.worldMap].every(Number.isSafeInteger)||m.worldMap<=0)throw Error(k);
 const mondes=atlas[k]??=[];if(!mondes.includes(m.worldMap))mondes.push(m.worldMap);
}
const zones=liste('subareas',['id','areaId','customWorldMapId']);
fs.writeFileSync('src-tauri/src/zones_cartes.json',JSON.stringify(Object.fromEntries(zones.map(o=>[o.id,[o.areaId,o.customWorldMapId]]))));
fs.writeFileSync('src-tauri/src/atlas.json',JSON.stringify(atlas));
console.log(cartes.length,Object.keys(atlas).length,zones.length);