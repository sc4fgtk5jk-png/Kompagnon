const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:980,height:850}}),errors=[];
await ctx.route(/^https?:/,r=>r.abort());
const fixtures={dofus:require('../../src-tauri/src/dofus_connus.json').dofus,evenements:require('../../src-tauri/src/evenements.json').evenements};
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')('+JSON.stringify(fixtures)+');'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));ctx.setDefaultTimeout(6000);
await p.goto(url('ui/index.html').href);
async function open(){await p.click('button[data-onglet=reglages]');await p.click('button[data-group=affichage]');await p.evaluate(()=>window.ouvrirRubrique('section-affichage'));}
await open();
const overlay=await ctx.newPage();
await overlay.goto(url('ui/barre.html').href);
await overlay.waitForSelector('#cadre .perso');
const size=await overlay.locator('#cadre').boundingBox();
for(const palette of ['glacier','braise','infernal','lagon']){
 await p.click('[data-skin='+palette+']');
 await overlay.waitForFunction(k=>(document.documentElement.dataset.palette||"infernal")===k,palette);
 assert.deepEqual(await overlay.locator('#cadre').boundingBox(),size);
}
for(const key of ['alerte','carte','chasse','guide','pl','recherche','vignettes']){
 const win=await ctx.newPage();
 await win.goto(url('ui/'+key+'.html').href);
 assert.deepEqual(await win.evaluate(()=>[document.documentElement.dataset.palette,document.documentElement.hasAttribute('data-density')]),['lagon',false],key);
 await win.close();
}
if(process.env.VISUEL)await p.locator('#look-panel').screenshot({path:process.env.VISUEL+'/Apparence-072.png'});
for(const width of [533,640,800,1024]){
 await p.setViewportSize({width,height:720});
 for(const d of ['compact','standard','large']){
   await p.selectOption('#look-density',d);
   assert(await p.locator('#look-panel').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
 }
}
await p.check('#look-custom');
await p.locator('#look-color').evaluate(e=>{e.value='#000000';e.dispatchEvent(new Event('change'))});
await p.waitForFunction(()=>JSON.parse(localStorage['apparence-v1']).custom);await p.reload();await open();
assert.equal(await p.inputValue('#look-color'),'#000000');
assert.equal(await p.inputValue('#look-density'),'large');
await p.waitForFunction(()=>document.querySelector('#look-custom').checked);assert(await p.isChecked('#look-custom'));
assert(!await p.evaluate(()=>apparenceValide({...JSON.parse(localStorage['apparence-v1']),color:'bad'})));
await p.uncheck('#look-overlays');
await overlay.waitForFunction(()=>!document.documentElement.dataset.palette);
await p.click('#look-reset');
assert.equal(await p.evaluate(()=>localStorage.getItem('apparence-v1')),null);
assert.equal(await p.inputValue('#look-density'),'standard');
assert.deepEqual(errors,[]);console.log('Apparence OK');
}finally{await browser.close()}})()
