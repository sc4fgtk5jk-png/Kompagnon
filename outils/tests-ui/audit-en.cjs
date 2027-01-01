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
const findings=new Map();
let pages=0;
async function audit(p,key){
 await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
 const texts=await p.evaluate(()=>{
   const out=[];
   for(const e of document.querySelectorAll('body *')){
     if(!e.getClientRects().length||getComputedStyle(e).visibility==='hidden')continue;
     out.push(e.title,e.placeholder,e.getAttribute('aria-label'),...Array.from(e.childNodes,n=>n.nodeType===3?n.data:null));
     if(e.tagName==='SELECT')out.push(...Array.from(e.querySelectorAll('optgroup'),g=>g.label),...Array.from(e.options,o=>o.text));
   }
   return [...new Set(out.filter(Boolean).map(s=>s.trim()))];
 });
 if(process.env.AUDIT_PNG)fs.writeFileSync(process.env.AUDIT_PNG+'/'+key+'.txt',texts.join('\n'));
 for(const s of texts){
   if(s==='Test du bandeau')continue;
   const t=s.replaceAll('Dofus pour les Noobs','').replaceAll('Tizécaille','').replaceAll('Français','');
   if(/[éèàçùâîûôëœê]|\b(les|une|pour|dans|avec|sans|des|sur|votre|vos|mon|mes|aucun|aucune|tous|tout|toutes|ouvrir|fermer|ajouter|supprimer|choisir|niveau|donjon|carte|personnage|suivant|retour|afficher|copier|nom|du|aux|par|ou|et|est|enregistrer|annuler|rechercher)\b/i.test(t)&&!findings.has(s))findings.set(s,key);
 }
 pages++;
 if(process.env.AUDIT_PNG)await p.screenshot({path:process.env.AUDIT_PNG+'/'+key+'.png',animations:'disabled'});
}
const p=await ctx.newPage();
await p.goto(pathToFileURL('ui/index.html').href);
await p.evaluate(()=>localStorage.setItem('rubriques-ouvertes','"*"'));
await p.click('[data-lang=en]');
await p.waitForSelector('html[lang=en]');
for(const tab of await p.locator('#onglets [data-onglet]').all()){
 const key=await tab.getAttribute('data-onglet');
 await tab.click();
 const groups=p.locator('button[data-group]:visible');
 const count=await groups.count();
 if(!count)await audit(p,key);
 for(let i=0;i<count;i++){
   await groups.nth(i).click();
   if(await p.locator('#section-succes:visible').count())await p.waitForSelector('.sc-row',{timeout:5000});
   await audit(p,key+'-'+i);
   if(await p.locator('#section-succes:visible').count()){
     assert.equal(await p.evaluate(()=>Object.keys(window.achievementEN).length===window.catalogueSucces.length),true);
     const query=p.locator('#succes-recherche');
     for(const name of ['Beginner','Débutant']){
       await query.fill(name);
       assert.equal(await p.locator('.sc-title strong').first().textContent(),'Beginner');
     }
     await query.fill('');
   }
 }
}
for(const name of Object.keys(expected)){
 await p.goto(pathToFileURL('ui/'+name+'.html').href);
 await p.waitForSelector('html[lang=en]');
  await audit(p,name+'-overlay');
}
console.log(pages,'screens');
for(const [s,k] of findings)console.log(k,s.slice(0,170));
assert.deepEqual(errors,[]);
assert(pages>=34);
assert.equal(findings.size,0);
}finally{await browser.close()}
})();
