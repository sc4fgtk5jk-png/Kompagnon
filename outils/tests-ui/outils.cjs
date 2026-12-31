const fs=require("fs"),assert=require("node:assert/strict"),{chromium}=require("playwright"),url=require("url").pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:950,height:800}}),errors=[];
await ctx.route(/^https?:/,r=>r.abort());
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});('+(()=>{
localStorage.setItem("metier-stock/Par défaut",'{"289":5}');
localStorage.setItem("metier-prix-v1",'{"289":7,"400":10}');
const api=window.__TAURI__.core,old=api.invoke;api.invoke=async(k,a)=>{
if(k==='copier'){window.testCopy=a.texte;return}
if(k==='lire_pl')return {session:{nom:"Demo",prix:100,combats:2,clients:[{id:1,nom:"A",present:true,achetes:5,faits:2,paye:500},{id:2,nom:"B",present:true,achetes:4,faits:2,paye:250},{id:3,nom:"C",present:false,achetes:10,faits:0,paye:1000}]},runs:{Demo:[{combats:2,duree:120000}]}};
return old(k,a);
}}).toString()+')()'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4500);
await p.goto(url('ui/index.html').href);
await p.waitForSelector('#home-nav');
await p.evaluate(()=>{window.choisirOnglet("outils");window.ouvrirRubrique("section-metiers")});
await p.selectOption('#metier-choix','28');
const atlas=p.locator('.atlas-metier');
await atlas.locator('summary').click();
await atlas.getByRole('button',{name:'Ressources',exact:true}).click();
await atlas.locator('input').fill('ble');
assert.match(await atlas.innerText(),/Recettes associées \(2\)/);
await atlas.locator('.atlas-card button').filter({hasText:'Céréales'}).click();
assert.match(await atlas.innerText(),/Orge · Manque 2/);
assert.match(await atlas.innerText(),/Blé · En stock/);
await atlas.locator('.atlas-card button').filter({hasText:'Blé'}).click();
if(process.env.VISUEL)await atlas.screenshot({path:process.env.VISUEL+'/Atlas-073.png'});
await atlas.locator('input').fill('xxx');
assert.match(await atlas.innerText(),/Aucun résultat/);
await atlas.locator('summary').click();
await p.locator('.metier-recette').filter({hasText:"Incarnam"}).locator('.panier-ajout').click();
await p.selectOption('[aria-label="Palier à comparer"]','20');
await p.click('.panier-ajout');
assert.match(await p.innerText('.atelier-panier'),/27 kamas/);
await p.click('.atelier-panier button:has-text("Copier")');
assert.deepEqual((await p.evaluate(()=>window.testCopy)).split('\n').sort(),['1 × Blé','2 × Orge']);
if(process.env.VISUEL)await p.locator('.atelier-panier').screenshot({path:process.env.VISUEL+'/Panier-068.png'});
await p.locator('.panier-ligne button').last().click();
assert.match(await p.innerText('.atelier-panier'),/Stock suffisant/);
await p.click('[data-onglet=donjons]');
await p.getByText('Bestiaire',{exact:true}).filter({visible:true}).first().click();
await p.selectOption('#bestiaire-famille','2');
await p.click('#bestiaire-liste li[data-id="119"]');
const filter=p.getByLabel("Filtrer les butins");
await filter.fill("absent");assert.equal(await p.locator('.bestiaire-butins li:visible').count(),0);
await filter.fill("bândit");assert.equal(await p.locator('.bestiaire-butins li:visible').count(),1);
await p.setViewportSize({width:380,height:600});
await p.goto(url('ui/pl.html').href);
await p.getByText("Copier le bilan",{exact:true}).click();
const text=await p.evaluate(()=>window.testCopy);
assert.match(text,/3 combats pour finir/);assert.match(text,/150 kamas à régler/);
assert.match(await p.innerText('#contenu'),/≈ 3 min/);
if(process.env.VISUEL)await p.screenshot({path:process.env.VISUEL+'/Carnet-068.png'});
assert.deepEqual(errors,[]);console.log("Panier, butins, bilan PL OK");
}finally{await browser.close()}})()
