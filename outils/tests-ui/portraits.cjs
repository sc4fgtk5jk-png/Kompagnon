const fs=require("fs"),assert=require("node:assert/strict"),{chromium}=require("playwright"),url=require("url").pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:1140,height:840}}),errors=[];
await ctx.route(/^https?:/,r=>process.env.VISUEL && /^https:\/\/api\.dofusdb\.fr\/img\/monsters\/\d+\.png$/.test(r.request().url())?r.continue():r.abort());
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});('+(()=>{const api=window.__TAURI__.core,old=api.invoke;api.invoke=async(k,a)=>{
if(k==='lire_progression')return {Cra:{terminees:[439]},Enu:{quete:{id:439}}};
const r=await old(k,a);if(k==='lire_config')return {...r,chef_fin:'Cra',barre_etat:'etendue'};return r;
}}).toString()+')()'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
await p.goto(url('ui/index.html').href);
await p.click('[data-onglet=donjons]');
await p.click('#donjons-liste li[data-id="1"]');
await p.click('.df-liees summary');
const q=p.locator('.dj-quete').filter({hasText:'éternelle moisson'}).first();
await p.selectOption('.df-liees select','Cra');
assert.match(await q.innerText(),/Terminée/);
await p.selectOption('.df-liees select','Enu');
assert.match(await q.innerText(),/Suivie/);
await p.click('.df-liees button');
await p.waitForFunction(()=>document.querySelector('.df-liees select').value==='Enu');
if(process.env.VISUEL){
await p.waitForFunction(()=>document.querySelector('#donjon-fiche .portrait-m.boss')?.naturalWidth);
await p.locator('#section-donjons').screenshot({path:process.env.VISUEL+'/Donjons-067.png'});
}
for(const width of [533,800,1100]){
await p.setViewportSize({width,height:800});
assert(await p.locator('#donjon-fiche').evaluate(a=>a.scrollWidth<=a.clientWidth+1));
}
await p.goto(url('ui/barre.html').href);
await p.waitForSelector('.chef-hud');
assert.equal(await p.locator('.chef-hud').count(),1);
if(process.env.VISUEL)await p.locator('#cadre').screenshot({path:process.env.VISUEL+'/Barre-067.png'});
assert.deepEqual(errors,[]);console.log('OK');
}finally{await browser.close()}})()
