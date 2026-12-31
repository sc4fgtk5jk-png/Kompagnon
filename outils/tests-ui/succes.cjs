const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:950,height:1400}}),errors=[];
await ctx.route(/^https?:/,r=>process.env.VISUEL && /^https:\/\/api\.dofusdb\.fr\/img\/achievements\/\d+\.png$/.test(r.request().url())?r.continue():r.abort());
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});('+(()=>{
 const api=window.__TAURI__.core,old=api.invoke;
 api.invoke=async(k,a)=>k==='lire_progression'?{Cra:{terminees:[2551]},Eni:{terminees:[]}}:old(k,a);
}).toString()+')()'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
await p.goto(url('ui/index.html').href);
await p.click('[data-onglet=quetes]');
await p.click('[data-group=succes]');
await p.waitForSelector('.sc-row');
assert.equal(await p.locator('.sc-row').count(),24);
await p.click('#succes-apres');
assert.match(await p.innerText('#succes-info'),/Page 2/);
await p.fill('#succes-recherche','heraut des siecles');
await p.selectOption('#succes-perso','Cra');
const row=p.locator('.sc-row[data-id="9104"]');
assert.match(await row.innerText(),/1\/9/);
await row.locator('input').check();
await p.selectOption('#succes-perso','Eni');
assert(!await row.locator('input').isChecked());
assert.match(await row.innerText(),/0\/9/);
await p.selectOption('#succes-perso','Cra');
assert(await row.locator('input').isChecked());
await p.selectOption('#succes-categorie',{label:'La Source'});
await row.locator('input').uncheck();
await row.locator('summary').first().click();
await p.waitForSelector('.sc-quest summary');
if(process.env.VISUEL){
await row.locator('img').first().evaluate(i=>i.decode()).catch(()=>{});
await p.locator('#succes-liste').screenshot({path:process.env.VISUEL+'/Succes-070.png'});
}
await row.locator('.sc-quest summary').first().click();
await p.waitForSelector('.sc-quest ol');
assert(!await p.evaluate(()=>__appels.some(a=>a[0]==='ecrire_progression')));
await p.click('#succes-reset');
await p.fill('#succes-recherche','cour du bouftou royal');
await p.locator('.sc-row[data-id="37"] button').first().click();
await p.locator('.df-succes button:has-text("Suivre ce succès")').first().click();
await p.waitForSelector('.sc-row[data-id="37"]');
assert.equal(await p.locator('.sc-row').count(),1);
for(const width of [533,640,800]){
 await p.setViewportSize({width,height:720});
 assert(await p.locator('#section-succes').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
}
assert.deepEqual(errors,[]);console.log('Succès OK');
}finally{await browser.close()}})()
