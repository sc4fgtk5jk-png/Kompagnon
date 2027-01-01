// Depuis la racine : node outils/index-succes.cjs dossier-pages
// Pages DofusDB /{type}?$sort[id]=1&$limit=50&$skip=N, fichiers {type}-N.json.
// achievements sans extension objectiveIds, objectifs lus séparément.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
function read(type){
 const map=new Map();
 let total=1;
 for(let skip=0;skip<total;skip+=50){
  const page=JSON.parse(fs.readFileSync(path.join(process.argv[2],type+"-"+skip+".json"),"utf8").replace(/^\uFEFF/,""));
  assert.equal(page.skip,skip);
  if(skip)assert.equal(page.total,total);
  total=page.total;
  for(const x of page.data){assert(Number.isSafeInteger(x.id));map.set(x.id,x)}
 }
 assert.equal(map.size,total);
 return map;
}
const a=read("achievements"),d=read("dungeons"),o=read("achievement-objectives"),c=read("challenges");
const clean=s=>(s||"").replace(/\[challenge,(\d+)\]/g,(_,n)=>c.get(+n)?.name?.fr||"n° "+n).replace(/\s+/g," ").trim();
// Same DofusDB pages as index-succes.cjs. Match by ID and original text, never by position.
global.window={};
require('../ui/catalogue-succes.js');
const en={},objectives=new Map();
for(const x of o.values()){
 const id=Number(/^\(*Qf=(\d+)\)*$/.exec(x.criterion)?.[1]);
 const key=x.achievementId+':'+(id||clean(x.name?.fr));
 if(x.name?.en)objectives.set(key,x.name.en);
}
const english=s=>(s||'').replace("[!] Faire naître 1000 montures.","Breed 1,000 mounts.").replace(/\[challenge,(\d+)\]/g,(_,n)=>c.get(+n)?.name?.en||'#'+n).replace(/\s+/g,' ').trim();
for(const row of window.catalogueSucces){
 const x=a.get(row.id);
 assert.equal(row.nom,x.name.fr);
 const obj=row.obj.map(([name,id])=>english(objectives.get(row.id+':'+(id||name))));
 const dj=row.dj.map(([,id])=>d.get(id)?.name?.en);
 en[row.id]=[x.name.en,x.category.name.en,english(x.description.en),obj,dj];
}
const all=Object.values(en);
for(const i of [0,1,2,3,4]){
 const vals=all.flatMap(x=>x[i]);
 console.log(i,vals.length,vals.filter(v=>!v).length,vals.filter(v=>/\[|\{/.test(v)).slice(0,2));
}
fs.writeFileSync('ui/achievements-en.js','// DofusDB · LPNC-IA 1.0 · outils/achievements-en.cjs\nwindow.achievementEN='+JSON.stringify(en)+';\n');
