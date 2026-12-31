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
 const page=await ctx.newPage();
 ctx.setDefaultTimeout(15000);

 await page.goto(pathToFileURL('ui/index.html').href);

 await page.evaluate(()=>{
   const real=window.__TAURI__.core.invoke;
   window.__diagCalls=[];
   window.__TAURI__.core.invoke=async(cmd,args)=>{
     window.__diagCalls.push(cmd);
     if(cmd==="profil_bilan"){
       if(window.__absent) throw Error("secret");
       return {version:"0.64.1",normaux:6,secours:1,erreurs:1,copies:3,historique:{
         verification:{code:"aucune",date:"12/12/2026 10:11"},
         installation:{code:"echec",date:"secret"}}};
     }
     if(cmd==="mode_sur")return {incidents:[{coupee:true,nom:"secret"}],rapport:"secret"};
     if(cmd==="donnees_etat")return {version:"secret",erreur:"secret"};
     if(cmd==="etat_donnees")return {secours:"secret"};
     if(cmd==="copier"){window.__text=args.texte;return;}
     return real(cmd,args);
   };
 });
 await page.click('#onglets [data-onglet="reglages"]');
 await page.click('#groups [data-group="maj"]');
 await page.click('#profil-open-diag');
 await page.waitForSelector('#profil-copy:enabled');
 const report=await page.locator('#profil-bilan').innerText();
 for(const pattern of ['0.64.1','12/12/2026 10:11','échec de l’installation','Secours utilisés • 1','Fonctions suspendues • 1','cache de secours utilisé'])assert(report.includes(pattern),pattern);
 assert(!report.includes("secret"));
 await page.click('#profil-copy');
 assert.equal(await page.evaluate(()=>window.__text),report);
 for(const width of [533,640,800]){
   await page.setViewportSize({width,height:700});
   assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#profil-diag,#profil-diag button,#profil-bilan')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.id)),[]);
 }
 await page.evaluate(()=>window.__absent=true);
 await page.click('#profil-refresh');
 await page.waitForFunction(()=>document.querySelector('#profil-bilan').textContent.includes('lecture indisponible'));
 await page.click('#profil-copy');
 assert(!/secret|0\.64\.1/.test(await page.evaluate(()=>window.__text)));
 assert.equal(await page.evaluate(()=>window.__diagCalls.filter(c=>c==='profil_bilan').length),2);
 await page.click('#profil-combat');
 await page.waitForSelector('#etat-switch');
 await page.evaluate(()=>{window.choisirOnglet('reglages');window.ouvrirRubrique('section-depannage');});
 await page.click('#profil-updates');
 await page.waitForSelector('#profil-export');
 await page.click('#profil-open-diag');
 await page.click('#profil-map');
 await page.waitForSelector('#carte-principale');
 assert.deepEqual(errors,[]);
 console.log("Diagnostic local OK");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
