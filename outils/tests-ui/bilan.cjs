const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:1060,height:1140}}),errors=[];
await ctx.route(/^https?:/,r=>r.abort());
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
async function open(){
 await p.goto(url('ui/index.html').href);
 await p.click('[data-onglet=outils]');
 await p.click('[data-group=bilan]');
}
await open();
async function input(activity,name,minutes,income,cost){
 await p.selectOption('#bilan-activite',activity);
 for(const [k,v] of Object.entries({perso:name,minutes,gains:income,frais:cost}))await p.fill('#bilan-'+k,String(v));
 await p.click('#bilan-valider');
}
const amounts=()=>p.locator('#bilan-stats strong').evaluateAll(nodes=>nodes.map(x=>Number(x.textContent.replace(/[^0-9-]/g,''))));
await input('Farm','Duo',30,25000,1000);
await input('Donjon','Groupe',90,6000,10000);
assert.deepEqual(await amounts(),[31000,11000,20000,10000]);
await open();
assert.deepEqual(await amounts(),[31000,11000,20000,10000]);
await p.click('#bilan-comparatif summary');
assert.deepEqual(await p.locator('#bilan-activites b').allTextContents(),['Farm','Donjon']);
if(process.env.VISUEL)await p.locator('#section-bilan').screenshot({path:process.env.VISUEL+'/Bilan-071.png'});
await p.selectOption('#bilan-personnage','@Groupe');
assert.deepEqual(await amounts(),[6000,10000,-4000,-2667]);
await p.click('#bilan-copier');
await p.waitForFunction(()=>window.__appels.some(([k,v])=>k==='copier'&&v.texte.includes('Groupe')));
await p.click('#bilan-liste button:has-text("Modifier")');
await p.fill('#bilan-gains','12000');
await p.click('#bilan-valider');
assert.deepEqual(await amounts(),[37000,11000,26000,13000]);
await p.selectOption('#bilan-filtre','Farm');
await p.selectOption('#bilan-periode','7');
assert.deepEqual(await amounts(),[25000,1000,24000,48000]);
for(const width of [533,640,800]){
 await p.setViewportSize({width,height:720});
 assert(await p.locator('#section-bilan').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
}
p.once('dialog',d=>d.accept());
await p.click('#bilan-liste button:has-text("Supprimer")');
assert.equal(await p.locator('#bilan-liste .bil-row').count(),0);
assert(!await p.evaluate(()=>bilanValide([{...JSON.parse(localStorage['bilan-v1'])[0],minutes:0}])));
assert.deepEqual(errors,[]);console.log('Bilan OK');
}finally{await browser.close()}})()
