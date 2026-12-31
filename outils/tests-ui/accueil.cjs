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
 const page=await ctx.newPage(), guide=await ctx.newPage();
 ctx.setDefaultTimeout(15000);
 await guide.goto(pathToFileURL('ui/guide.html').href);
 await page.goto(pathToFileURL('ui/index.html').href);
 await page.click('#home-nav');
 for(const width of [533,640,800]){
   await page.setViewportSize({width,height:720});
   for(const count of [0,4]){
     await page.evaluate(n=>{
       window.persosConnectes=()=>Array.from({length:n},(_,i)=>({p:{nom:'PersonnageAuNomVraimentTresLongNumero'+i,couleur:'#f60'}}));
       document.dispatchEvent(new Event('rubrique-visible'));
     },count);
     assert.equal(await page.locator('#roster span').count(),count);
     await page.click('#edit-pins');
     const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#home button,#pin-picker,#dashboard article')].filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.innerText));
     console.log(width,count,overflow);
     assert.deepEqual(overflow,[]);
     await page.click('#pin-cancel');
   }
 }
 await page.click('#edit-pins');
 await page.click('#pin-options [data-go=carte]');
 await page.click('#pin-options [data-go=farm]');
 await page.click('#pin-save');
 await page.reload();
 await page.click('#quick [data-go=farm]');
 await page.waitForSelector('#section-farm');
 await page.click('#home-nav');
 await page.waitForSelector('#recent-links [data-go=farm]');
 await page.click('#edit-pins');
 await page.click('#pin-reset');
 await page.click('#pin-save');
 await page.waitForSelector('#quick [data-go=carte]');
 await page.click('#home-plan');
 await guide.waitForSelector('#plan[open]');
 await guide.click('#plan-close');
 await page.click('#home-plan');
 await guide.waitForSelector('#plan[open]');
 await guide.click('#plan-close');
 await page.click('#onglets [data-onglet="quetes"]');
 await page.click('#ouvrir-parcours');
 await guide.waitForSelector('#plan[open]');
 assert.deepEqual(errors,[]);
 console.log('Accueil OK');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
