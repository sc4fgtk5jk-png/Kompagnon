const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:800,height:720}});
await ctx.route(/^https?:/,r=>r.abort());
const fixtures={dofus:require('../../src-tauri/src/dofus_connus.json').dofus,evenements:require('../../src-tauri/src/evenements.json').evenements};
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')('+JSON.stringify(fixtures)+');'});
const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
await p.goto(url('ui/guide.html').href);
await p.waitForTimeout(300);
assert.deepEqual(await p.evaluate(()=>[0,50,51,100,101,135,150,151,190,191,1000,1001].map(n=>Number(moisson.stone(n).split(' · ')[1]||0))),[0,50,100,100,150,150,150,190,190,1000,1000,0]);
assert.equal(await p.evaluate(()=>moisson.ids.size),286);
assert.match(await p.evaluate(()=>moisson.panel(true).textContent),/Gargantuesque/);
await p.evaluate(async()=>{

 listeArchis=[{id:2587,nom:'Seripoth',niveau:123},{id:3178,nom:'Krokette',niveau:50}];
 if(blocAide({id:2581,texte:'Rapporter une âme de Seripoth'},{id:439}).childNodes.length)throw Error('false loot');
 await afficherArchidex({});
});
assert.equal(await p.locator('.archi-ligne').count(),1);
assert.match(await p.innerText('.archi-ligne'),/Seripoth/);
await p.fill('.capture-ocre input','135');
assert.match(await p.innerText('.capture-ocre output'),/Grande.*150/);
await p.getByText('Inclure les archimonstres hors quête').click();
assert.equal(await p.locator('.archi-ligne').count(),2);
assert.deepEqual(errors,[]);console.log('Moisson OK');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
