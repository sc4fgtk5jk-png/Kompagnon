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
 ctx.setDefaultTimeout(3800);
 await guide.goto(pathToFileURL('ui/guide.html').href);
 await page.goto(pathToFileURL('ui/index.html').href);

 await page.waitForSelector('#home-nav');
 await page.evaluate(()=>{window.choisirOnglet('reglages');window.ouvrirRubrique('section-en-jeu');});
 for(const name of ['guide','chasse','pl','carte']){
   const selector='#'+name+'-visible';
   const calls=()=>page.evaluate(k=>window.__appels.filter(a=>a[0]==='afficher_'+k).map(a=>a[1].visible),name);
   const before=(await calls()).length;
   const initial=await page.isChecked(selector);
   const expected=[];
   for(let i=0;i<20;i++){
     await page.click(selector);
     expected.push(i%2?initial:!initial);
     assert.equal(await page.isChecked(selector),expected[i]);
   }
   assert.deepEqual((await calls()).slice(before),expected);
   console.log(name, '10 cycles OK');
 }
 assert.deepEqual(errors,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
