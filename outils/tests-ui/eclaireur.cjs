const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:800,height:720}});
await ctx.route(/^https?:/,r=>r.abort());
const fixtures={dofus:require('../../src-tauri/src/dofus_connus.json').dofus,evenements:require('../../src-tauri/src/evenements.json').evenements};
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')('+JSON.stringify(fixtures)+');'});
const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
await p.goto(url('ui/index.html').href);
await p.click('#find-feature');
await p.fill('#query','Comment battre le Bouftou Royal ?');
await p.locator('.fiche-locale').filter({hasText:'Cour du Bouftou Royal'}).first().click();
assert.match(await p.innerText('.eclaireur'),/frappe au contact/);
if(process.env.VISUEL)await p.locator('#finder').screenshot({path:process.env.VISUEL+'/eclaireur.png'});
await p.locator('.eclaireur button').filter({hasText:'Revenons à nos bouftons'}).click();
await p.waitForSelector('.eclaireur p span');
assert.match(await p.innerText('.eclaireur'),/Cour du Bouftou Royal/);
await p.fill('#query','eternelle moisson');
await p.locator('.fiche-locale').first().click();
assert.match(await p.innerText('.eclaireur h3'),/éternelle moisson/i);
await p.fill('#query','initiative');
await p.waitForSelector('#matches button');
assert.equal(await p.locator('.fiche-locale').count(),0);
await p.fill('#query','Cour du Bouftou Royal');
await p.locator('.fiche-locale').first().click();
await p.locator('.eclaireur button').filter({hasText:'Fiche du donjon'}).click();
assert.equal(await p.getAttribute('body','data-onglet'),'donjons');
assert.deepEqual(errors,[]);console.log('Éclaireur OK');
}finally{await browser.close()}})()
