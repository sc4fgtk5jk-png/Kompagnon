// Validate the shipped indexes without network access or the development cache.
const assert=require('node:assert/strict');
global.window={};
for(const name of ['index-eclaireur','catalogue-donjons','catalogue-succes','achievements-en']){
  require('../ui/'+name+'.js');
}
const {indexEclaireur:index,catalogueDonjons:atlas,catalogueSucces:rows,achievementEN:en}=window;
const unique=list=>{
  const ids=new Map(list.map(row=>[row[0],row]));
  assert.equal(ids.size,list.length,'Duplicate ID');
  for(const [id,name] of list)assert(Number.isSafeInteger(id)&&name.trim(),String(id));
  return ids;
};
const quests=unique(index.quests),dungeons=unique(index.dungeons);
unique(rows.map(a=>[a.id,a.nom]));
assert(quests.size && dungeons.size && rows.length);
assert.equal(Object.keys(en).length,rows.length);
let objectives=0,links=0;
for(const a of rows){
  const [name,category,description,labels,places]=en[a.id];
  assert(name.trim()&&category.trim()&&(!a.desc||description.trim()),String(a.id));
  assert.equal(labels.length,a.obj.length);
  assert.equal(places.length,a.dj.length);
  assert([...labels,...places].every(label=>label.trim()),String(a.id));
  for(const [,q] of a.obj)if(q!=null)assert(quests.has(q),'Quest '+q);
  for(const [,d] of a.dj)assert(dungeons.has(d),'Dungeon '+d);
  objectives+=labels.length;
}
for(const byQuest of Object.values(atlas.liens)){
  for(const [key,row] of Object.entries(byQuest)){
    const quest=quests.get(Number(key));
    assert(quest,'Missing quest '+key);
    assert.equal(row.nom,quest[1]);
    const seen=new Set();
    for(const [objective,step] of row.objectifs){
      assert(Number.isSafeInteger(objective)&&step>=1&&step<=quest[2],key+' / '+objective);
      assert(!seen.has(objective),'Duplicate objective '+objective);
      seen.add(objective);
      links++;
    }
  }
}
assert(links>0);
console.log({quests:quests.size,dungeons:dungeons.size,achievements:rows.length,objectives,links});
