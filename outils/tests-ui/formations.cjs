const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:850,height:800}}),errors=[];
await ctx.route(/^https?:/,r=>r.abort());
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});('+(()=>{
 const api=window.__TAURI__.core,old=api.invoke;
 window.writes=[];
 api.invoke=async(k,a)=>{
  if(k==='lire_config')return {...await old(k,a),chef_fin:'Cra'};
  if(k==='enregistrer_config')window.writes.push(JSON.parse(JSON.stringify(a.config)));
  if(k==='profil_lire')return {format:'Kompagnon',version:1,reglages:await old('lire_config'),outils:a.outils,fichiers:{'progression.json':{}}};
  if(k==='profil_exporter'){window.exported=a.profil;return 'test'}
  return old(k,a)
 };
}).toString()+')()'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
async function open(){
 await p.goto(url('ui/index.html').href);
 await p.click('button[data-onglet=equipe]');
 await p.click('#formations summary');
 await p.waitForSelector('#formation-membres input[value=Cra]');
}
await open();
await p.fill('#formation-nom','Duo');
await p.uncheck('#formation-membres [value=Eni]');
await p.check('#formation-membres [value=Enu]');
await p.click('[aria-label="Monter Enu"]');
await p.click('[aria-label="Monter Enu"]');
await p.click('#formation-sauver');
assert.equal(await p.evaluate(()=>writes.length),0);
assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem("formations-v1"))),[{nom:"Duo",membres:["Enu","Cra"]}]);
await open();
await p.selectOption('#formation-liste','0');
await p.click('#formation-activer');
await p.waitForSelector('#formation-annuler');
const result=await p.evaluate(()=>writes.at(-1));
assert.equal(result.chef_fin,'Cra');
assert.deepEqual(result.persos.map(r=>[r.nom,r.actif]),[['Enu',true],['Cra',true],['Eni',false]]);
assert.equal(result.persos[1].raccourci,'Alt+Digit1');
if(process.env.VISUEL)await p.locator('#formations').screenshot({path:process.env.VISUEL+'/Equipes-069.png'});
await p.click('#formation-annuler');
await p.waitForFunction(()=>window.writes.length===2 && document.getElementById('formation-annuler').hidden);assert.deepEqual(await p.evaluate(()=>writes.at(-1).persos.map(r=>[r.nom,r.actif])),[['Cra',true],['Eni',true],['Enu',false]]);
await p.fill('#formation-nom','Sans chef');
await p.uncheck('#formation-membres [value=Cra]');
await p.click('#formation-sauver');
await p.click('#formation-activer');
await p.waitForFunction(()=>document.getElementById('formation-etat').textContent.includes('absent'));assert.match(await p.innerText('#formation-etat'),/absent/);
assert.equal(await p.evaluate(()=>writes.length),2);
await p.evaluate(()=>document.getElementById('profil-export').click());
await p.waitForFunction(()=>window.exported);
assert.equal(await p.evaluate(()=>JSON.parse(exported.outils['formations-v1']).length),2);
assert(!await p.evaluate(()=>formationsValides([{nom:'X',membres:['A','A']}])));
for(const width of [533,640,800]){
 await p.setViewportSize({width,height:720});
 assert(await p.locator('#formations').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
}
assert.deepEqual(errors,[]);console.log('Profils équipe OK');
}finally{await browser.close()}})()
