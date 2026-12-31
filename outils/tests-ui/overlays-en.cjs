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
 const expected={alerte:'Timer complete',carte:'Mini-map',chasse:'Treasure hunt',guide:'Quest guide',pl:'Leveling log',recherche:'Quick search',vignettes:'Live previews',barre:'Team bar'};
 const control=await ctx.newPage();
 await control.goto(pathToFileURL('ui/index.html').href);
 await control.evaluate(()=>localStorage.setItem('langue','en'));
 for(const [name,title] of Object.entries(expected)){
   const p=await ctx.newPage();p.setDefaultTimeout(5000);
   await p.goto(pathToFileURL('ui/'+name+'.html').href);
   await p.waitForSelector('html[lang=en]');
   assert.equal(await p.title(),title,name);
   if(name==='guide')await p.getByText('By area',{exact:true}).first().waitFor();
   if(name==='chasse'){
     await p.click('[data-onglet=base]');
     await p.getByText('Copy my clues',{exact:true}).waitFor();
   }
   if(name==='pl'){
     await p.click('[data-onglet=suivi]');
     await p.getByText('Fights promised',{exact:true}).first().waitFor();
     const input=p.locator('input[placeholder="E.g. Xelor-36"]');
     await input.fill('Force');
     await p.evaluate(()=>{const n=document.createElement('span');n.className='nom';n.textContent='Fermer';n.id='test-name';document.body.append(n)});
     for(const lang of ['fr','en']){
       await control.evaluate(lang=>localStorage.setItem('langue',lang),lang);
       await p.waitForSelector('html[lang='+lang+']');
       const fr=lang==='fr';
       assert.equal(await p.title(),fr?'Carnet PL':'Leveling log');
       assert.equal(await p.inputValue(fr?'input[placeholder="Ex. Xelor-du-36"]':'input[placeholder="E.g. Xelor-36"]'),'Force');
       assert.equal(await p.textContent('#test-name'),'Fermer');
       assert.equal(await p.textContent('[data-onglet=calcul]'),fr?'Calcul':'Calculator');
     }
   }
   await p.close();
 }
 assert.deepEqual(errors,[]);console.log('Overlays FR/EN OK');
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
