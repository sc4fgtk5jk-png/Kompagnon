const assert=require('node:assert/strict');
const {chromium}=require('playwright'),fs=require('fs'),{pathToFileURL}=require('url');
const read=n=>JSON.parse(fs.readFileSync('src-tauri/src/'+n+'.json'));
const fixtures={dofus:read('dofus_connus').dofus,evenements:read('evenements').evenements};
const stub=fs.readFileSync('outils/tests-ui/stub.js','utf8');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,headless:true});
 try{
 const ctx=await browser.newContext({locale:'fr-FR'});
 await ctx.route(/^https?:/,r=>r.abort());
 await ctx.addInitScript({content:'('+stub.trim()+')('+JSON.stringify(fixtures)+')'});
 const errors=[];
 ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
await ctx.addInitScript({content:'('+(()=>{
  if(location.protocol!=='file:')return;localStorage.setItem('langue','en');
  const api=window.__TAURI__.core,old=api.invoke;
  api.invoke=async(cmd,args)=>{
    if(cmd==='chercher_quetes'&&args.english&&args.texte==='Bird')return [{id:101,nom:"L'éveil du Tofu",nom_en:'Bird Song',niveau:12}];
    const v=await old(cmd,args);
    if(cmd==='charger_quete'&&args.id===101){
      v.nom_en='Bird Song';
      const step=v.etapes[0];step.nom_en='A Strange Bird';step.description_en='A bird needs your help.';
      step.objectifs[0].texte_en='Speak to Bob';step.objectifs[0].dialogue=1193;
      step.objectifs[1].texte_en='Defeat 3 Tofus';
    }
    if(cmd==='aide_objectif'&&args.dialogue===1193)return {pnj:'Retrouve cet oiseau.',pnj_en:'Find the bird.',objets:[]};
    return v;
  };
}).toString()+')()'});
const p=await ctx.newPage();p.setDefaultTimeout(5000);
await p.goto(pathToFileURL('ui/guide.html').href);
await p.waitForSelector('input[placeholder="Quest name…"]');
await p.fill('input[placeholder="Quest name…"]','Bird');
await p.locator('.resultat').filter({hasText:'Bird Song'}).first().click();
await p.waitForSelector('.pnj-texte',{state:'attached'});
assert.equal(await p.textContent('.pnj-texte'),'Find the bird.');
assert.equal(await p.textContent('.etape-nom'),'A Strange Bird');
assert.equal(await p.textContent('.objectif .texte'),'Speak to Bob');
assert.match(await p.textContent('#contenu'),/A bird needs your help/);
assert.match(await p.textContent('#contenu'),/Level 12 · 2 steps/);
assert.match(await p.textContent('#contenu'),/Récupérer 2 paquetages/);
const before=await p.evaluate(()=>JSON.stringify(suivi()));
for(const lang of ['fr','en']){
  await p.evaluate(lang=>{localStorage.setItem('langue',lang);window.dispatchEvent(new StorageEvent('storage',{key:'langue',newValue:lang}))},lang);
  assert.equal(await p.textContent('.pnj-texte'),lang==='fr'?'Retrouve cet oiseau.':'Find the bird.');
  assert.equal(await p.textContent('.objectif .texte'),lang==='fr'?'Aller voir Bob le PNJ':'Speak to Bob');
  assert.equal(await p.evaluate(()=>JSON.stringify(suivi())),before);
}
assert.deepEqual(errors,[]);console.log('Quest labels, dialogue, fallback and progress OK');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
