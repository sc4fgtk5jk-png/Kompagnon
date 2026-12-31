const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:800,height:720}});
await ctx.route(/^https?:/,r=>process.env.VISUEL&&r.request().url().startsWith("https://api.dofusdu.de/dofus3/v1/img/item/")?r.continue():r.abort());
const fixtures={dofus:require('../../src-tauri/src/dofus_connus.json').dofus,evenements:require('../../src-tauri/src/evenements.json').evenements};
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')('+JSON.stringify(fixtures)+');'});
const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
const effect=(name,a,b=0)=>({type:{name},int_minimum:a,int_maximum:b,ignore_int_max:!b});
const set={ankama_id:1,name:'Set',effects:{2:[effect('Puissance',50)]}};
const sample=(id,name,effects)=>({item:{ankama_id:id,type:{name},name,level:200,effects,parent_set:{id:1}},set});
const data=process.env.SAMPLES?JSON.parse(fs.readFileSync(process.env.SAMPLES,'utf8')):[
  sample(1,'Amulette',[effect('Puissance',51,70),effect('% Résistance Terre',6,8),effect('Résistance Critiques',-20,-16)]),
  sample(2,'Ceinture',[effect('Puissance',41,60),effect('Résistance Terre',5),effect('Résistance Critiques',-25,-16)])];
await p.goto(url('ui/index.html').href);
await p.evaluate(data=>{
 const api=window.__TAURI__.core,old=api.invoke;
 api.invoke=async(k,a)=>k==='chercher_equipement'?data.slice(0,3).map(x=>x.item):k==='lire_equipement'?data.find(x=>x.item.ankama_id===a.id):old(k,a);
},data);
const open=()=>p.evaluate(()=>{window.choisirOnglet("outils");window.ouvrirRubrique("section-comparateur")});
await open();
const root=p.locator('#equip78'),q=root.locator('form input');
await q.fill('Strigide');await q.press('Enter');
const rows=root.locator('.eqResults .eqRow');
await rows.first().locator('button').first().click();
await root.getByText('A → B',{exact:true}).click();
await rows.nth(1).locator('button').last().click();
const values=k=>root.locator('tr').evaluateAll((rs,k)=>Array.from(rs.find(r=>r.cells[0].textContent===k)?.cells||[]).slice(1).map(c=>c.textContent),k);
assert.deepEqual(await values('Puissance'),['70','180','+110']);
assert.deepEqual(await values('Résistance Critiques'),['-16','-32','-16']);
assert.deepEqual(await values('% Résistance Terre'),['8','8','0']);
if(!process.env.SAMPLES)assert.deepEqual(await values('Résistance Terre'),['0','5','+5']);
if(process.env.VISUEL)await p.setViewportSize({width:840,height:1800});
if(process.env.VISUEL)await p.locator('#section-comparateur').screenshot({path:process.env.VISUEL+'/comparateur78.png'});
await root.locator('input[type=checkbox]').first().check();
assert.deepEqual(await values('Résistance Critiques'),['-20','-45','-25']);
await root.locator('input[type=checkbox]').last().check();
assert.deepEqual(await values('% Résistance Terre'),[]);
await p.reload();await open();
assert.deepEqual(await values('Puissance'),['51','142','+91']);
await root.getByText('A ⇄ B',{exact:true}).click();
assert.deepEqual(await values('Puissance'),['142','51','-91']);
await root.locator('.eqBuilds button').nth(1).click();
assert.deepEqual(await values('Puissance'),[]);
await p.setViewportSize({width:533,height:520});
assert(await root.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
assert.deepEqual(errors,[]);console.log('Comparatif OK');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
