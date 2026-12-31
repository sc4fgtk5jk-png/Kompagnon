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
const quests=new Map(require("../audit-cache/fiches.json").map(q=>[q.id,q.nom]));
const clean=s=>(s||"").replace(/\[challenge,(\d+)\]/g,(_,n)=>c.get(+n)?.name?.fr||"n° "+n).replace(/\s+/g," ").trim();
const rows={};
for(const x of a.values()){
 assert(x.name.fr && x.category.name.fr);
 rows[x.id]={id:x.id,nom:x.name.fr,cat:x.category.name.fr,lv:x.level,pts:x.points,compte:!!x.accountLinked,
  img:x.iconId,desc:clean(x.description.fr),obj:[],dj:[]};
}
let orphan=0;
for(const x of o.values()){
 const r=rows[x.achievementId];
 if(!r){orphan++;continue}
 const quest=Number(/^\(*Qf=(\d+)\)*$/.exec(x.criterion)?.[1]);
 const label=clean(x.name?.fr);
 if(quests.has(quest))r.obj.push([quests.get(quest),quest]);
 else if(label)r.obj.push([label]);
}
for(const x of d.values())for(const id of x.achievements||[]){
 if(rows[id] && x.name.fr)rows[id].dj.push([x.name.fr,x.id]);
}
const list=Object.values(rows);
assert.equal(rows[9104].obj.filter(x=>x[1]).length,9);
assert(rows[37].dj.some(x=>x[1]===1));
console.log({total:list.length,objectives:o.size,orphan,quest:list.filter(x=>x.obj.some(y=>y[1])).length,dungeon:list.filter(x=>x.dj.length).length,quests:new Set(list.flatMap(x=>x.obj.map(y=>y[1]).filter(Boolean))).size});
fs.writeFileSync("ui/catalogue-succes.js","// DofusDB · généré par outils/index-succes.cjs\nwindow.catalogueSucces="+JSON.stringify(list)+";\n");
