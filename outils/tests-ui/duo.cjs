const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:800,height:720}});
await ctx.route(/^https?:/,r=>r.abort());
const fixtures={dofus:require('../../src-tauri/src/dofus_connus.json').dofus,evenements:require('../../src-tauri/src/evenements.json').evenements};
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')('+JSON.stringify(fixtures)+');'});
const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
await ctx.addInitScript(()=>{
 localStorage.setItem('langue','fr');
 window.addEventListener('DOMContentLoaded',()=>{
  const api=window.__TAURI__.core,old=api.invoke;
  api.invoke=async(k,a)=>k==='lire_progression'?{Aube:{quete:{id:101,nom:"L’éveil du Tofu"},etape:0,faits:[12]},Nox:{quete:{id:101,nom:"L’éveil du Tofu"},etape:1,faits:[]}}:old(k,a);
 });
});
await p.goto(url('ui/index.html').href);
await p.click('button[data-onglet=quetes]');
await p.click('#duo-toggle');
await p.waitForSelector('#duo-steps button');
assert.equal(await p.locator('#duo-steps .duo-done').count(),1);
assert.equal(await p.locator('#duo-steps button').count(),1);
await p.click('#duo-steps button');
assert.equal(await p.evaluate(()=>document.querySelector('#carte-principale').__carte.etat().camera.cx),3);
for(const width of [533,800,1200,1440]){
 await p.setViewportSize({width,height:850});
 const a=await p.locator('#section-carte').boundingBox(),b=await p.locator('#section-quetes').boundingBox();
 assert(width>=1200?a.x>=b.x+b.width:b.y>=a.y+a.height-1,JSON.stringify({width,a,b}));
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),String(width));
}
if(process.env.VISUEL)await p.locator('#duo-panels').screenshot({path:process.env.VISUEL+'/duo77.png'});await p.selectOption('#duo-perso','Nox');
await p.waitForSelector('#duo-steps button',{state:'hidden'});
await p.waitForFunction(()=>document.querySelector('#duo-steps').textContent.includes('Retour au calme'));
await p.click('button[data-onglet=outils]');
assert(await p.isVisible('#section-carte'));
await p.click('button[data-onglet=reglages]');
assert(await p.isHidden('#section-carte'));
await p.click('button[data-onglet=donjons]');
// A visible map alone can also mean the standalone Map tab was restored.
const checkDuo=async()=>{
  await p.waitForSelector('body[data-onglet=donjons] #section-donjons');
  assert.equal(await p.getAttribute('#duo-toggle','aria-pressed'),'true');
  assert.deepEqual(await p.evaluate(()=>['onglet-principal','duo-carte'].map(k=>localStorage.getItem(k))),['donjons','1']);
};
await checkDuo();
await p.reload();
await checkDuo();
assert(await p.isVisible('#section-carte'));
await p.click('#duo-toggle');
assert(await p.isHidden('#section-carte'));
await p.click('button[data-onglet=carte]');
assert(await p.isVisible('#section-carte'));
assert.equal(await p.locator('#carte-principale .km-texte').count(),1);
assert.deepEqual(errors,[]);console.log('Duo OK');
}finally{await browser.close()}})()
