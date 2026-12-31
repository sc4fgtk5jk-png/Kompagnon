const fs=require("fs"),assert=require("node:assert/strict"),{chromium}=require("playwright"),url=require("url").pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:950,height:800}}),errors=[];
await ctx.route(/^https?:/,r=>process.env.ALMA && r.request().url().startsWith("https://api.dofusdu.de/dofus3/v1/img/item/")?r.continue():r.abort());
const base=fs.readFileSync('outils/tests-ui/stub.js','utf8').trim();
const live=process.env.ALMA?JSON.parse(fs.readFileSync(process.env.ALMA,'utf8').replace(/^\uFEFF/,'')):null;
await ctx.addInitScript({content:'('+base+')({});('+((data)=>{
 const api=window.__TAURI__.core,old=api.invoke;
 api.invoke=async(k,a)=>{
   if(k==='copier'){window.copie=a.texte;return}
   if(data&&k==='almanax_semaine')return data.map(d=>({date:d.date,offrande:d.tribute.item.name,item_id:d.tribute.item.ankama_id,quantite:d.tribute.quantity,bonus:d.bonus.description,image:d.tribute.item.image_urls.icon}));
   const res=await old(k,a);
   if(k==='almanax_semaine')res[0]={...res[0],item_id:289,offrande:'Blé'};
   return res;
 };
}).toString()+')('+JSON.stringify(live)+')'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7500);
await p.goto(url('ui/index.html').href);
const go=section=>p.evaluate(section=>{window.choisirOnglet(document.querySelector('#section-'+section).closest('[data-panneau]').dataset.panneau);window.ouvrirRubrique('section-'+section)},section);
await go('almanax');
await p.locator('.alma-onglet').filter({hasText:'7 jours'}).click();
await p.waitForSelector('.semaine-actions select');
assert.equal(await p.locator('.alma-jour').count(),7);
await p.selectOption('.semaine-actions select','4');
if(live){
 await p.locator('.alma-jour img').last().scrollIntoViewIfNeeded();
 await p.waitForFunction(()=>[...document.querySelectorAll('.alma-jour img')].every(i=>i.naturalWidth));
 await p.locator('#almanax').screenshot({path:process.env.VISUEL+'/almanax76.png'});
 await p.click('.semaine-actions .ajout-commun');await p.click('#ouvrir-courses');
 await p.waitForFunction(()=>document.querySelectorAll('.course img').length===7&&[...document.querySelectorAll('.course img')].every(i=>i.naturalWidth));
 await p.locator('#courses').screenshot({path:process.env.VISUEL+'/panier76.png'});
 console.log('7 images Almanax et panier OK');return
}
await p.click('.semaine-actions button:first-of-type');
await p.locator('.alma-jour input').first().check();
await p.click('.semaine-actions .ajout-commun');
await p.evaluate(()=>{localStorage.setItem('metier-stock/Par défaut','{"289":5}');localStorage.setItem('metier-prix-v1','{"289":7}')});
await go('metiers');await p.selectOption('#metier-choix','28');
await p.locator('.metier-recette').filter({hasText:'Incarnam'}).locator('.ajout-commun').click();
await p.click('#ouvrir-courses');
assert.equal(await p.locator('.course').count(),1);
assert.equal(await p.inputValue('.course input'),'12');
assert.match(await p.innerText('#courses'),/49 K/);
await p.click('#courses .courses-actions:last-child button:last-child');
assert.equal(await p.evaluate(()=>window.copie),'7 × Blé');
await p.fill('.course input','15');
await p.click('#courses .courses-actions:last-child button:last-child');
assert.equal(await p.evaluate(()=>window.copie),'10 × Blé');
await p.keyboard.press('Escape');
await go('donjons');await p.click('#donjons-liste li[data-id="1"]');await p.click('#donjon-fiche .ajout-commun');
await p.reload();await p.click('#ouvrir-courses');
assert.equal(await p.locator('.course').count(),2);
assert.match(await p.innerText('#courses'),/Clef/);
await p.locator('.course button').last().click();
assert.equal(await p.locator('.course').count(),1);
await p.setViewportSize({width:533,height:570});
assert(await p.locator('#courses').evaluate(e=>e.clientWidth>=e.scrollWidth));
await p.keyboard.press('Escape');await p.evaluate(()=>{localStorage.setItem('metier-serveur','Autre');panierCommun.badge()});
await p.click('#ouvrir-courses');assert.equal(await p.locator('.course').count(),0);
assert.deepEqual(errors,[]);console.log('Panier commun OK');
}finally{await browser.close()}})()
