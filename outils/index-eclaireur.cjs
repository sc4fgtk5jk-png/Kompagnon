// Générer depuis la racine du dépôt avec le cache audité de DofusDB.
const fs=require('node:fs'),assert=require('node:assert/strict');
global.window={};
require('../ui/catalogue-succes.js');
const strategies=require('../src-tauri/src/strategies_donjons.json').donjons;
const names=new Map(window.catalogueSucces.flatMap(x=>x.dj).map(([name,id])=>[id,name]));
const dungeons=[...names].map(([id,name])=>[id,name,strategies[id]?.resume||'',strategies[id]?.pieges||'',strategies[id]?.roles||'',strategies[id]?.erreurs||'']);
const quests=new Map();
for(let i=0,total=1;i*50<total;i++){
 const page=JSON.parse(fs.readFileSync('audit-cache/q'+i+'.json','utf8').replace(/^\uFEFF/,''));
 total=page.total;
 for(const q of page.data)if(q.name?.fr)quests.set(q.id,[q.id,q.name.fr,q.steps.length]);
 assert.equal(page.skip,i*50);
}
fs.writeFileSync('ui/index-eclaireur.js','// DofusDB · LPNC-IA 1.0 · outils/index-eclaireur.cjs\nwindow.indexEclaireur='+JSON.stringify({dungeons,quests:[...quests.values()]})+';\n');
console.log(dungeons.length,quests.size);
