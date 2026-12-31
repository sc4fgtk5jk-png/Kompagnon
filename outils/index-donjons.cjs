// Usage depuis la racine : node outils/index-donjons.cjs dossier-pages-monstres
// Pages DofusDB /monsters?$limit=50&$select[]=id&$select[]=gfxId&$sort[id]=1&$skip=N, fichiers N.json.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const portraits={},liens={},seen=new Set(),quests=new Set();
for(let skip=0,total=1;skip<total;skip+=50){
 const page=read(path.join(process.argv[2],skip+'.json'));
 total=page.total;
 assert.equal(page.skip,skip);
 for(const m of page.data){
   seen.add(m.id);
   if(Number.isSafeInteger(m.gfxId)&&m.gfxId>0&&m.img==='https://api.dofusdb.fr/img/monsters/'+m.gfxId+'.png') portraits[m.id]=m.gfxId;
 }
 if(skip+50>=total)assert.equal(seen.size,total);
}
for(let i=0,total=1;i*50<total;i++){
 const page=read('audit-cache/q'+i+'.json');
 total=page.total;
 for(const q of page.data){
  quests.add(q.id);
  for(const [step,s] of q.steps.entries())for(const o of s.objectives){
   const ds=[...new Set(o.need?.generated?.dungeons||[])];
   for(const id of ds){
    if(!Number.isSafeInteger(id)||id<=0)continue;
    const dest=liens[id]??={};
    const row=dest[q.id]??={nom:q.name.fr,objectifs:[]};
    row.objectifs.push([o.id,step+1,ds.length]);
   }
  }
 }
 if((i+1)*50>=total)assert.equal(quests.size,total);
}
assert.equal(portraits[147],74);
console.log(Object.keys(portraits).length,Object.keys(liens).length,new Set(Object.values(liens).flatMap(Object.keys)).size);
fs.writeFileSync('ui/catalogue-donjons.js','// DofusDB · généré par outils/index-donjons.cjs\nwindow.catalogueDonjons='+JSON.stringify({portraits,liens})+';\n');
