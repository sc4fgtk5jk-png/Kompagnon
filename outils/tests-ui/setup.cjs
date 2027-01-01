const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME});
 try{
 for(const lang of ['fr','en']){
  const ctx=await browser.newContext({viewport:{width:533,height:570}});
  await ctx.route(/^https?:/,r=>r.abort());
  await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});('+(()=>{
   const api=window.__TAURI__.core,old=api.invoke;
   window.writes=[];
   api.invoke=async(k,a)=>{
    if(k==='verifier_maj')return null;
    if(k==='enregistrer_config'){
     if(window.failSave)throw Error('offline');
     writes.push(structuredClone(a.config));
    }
    return old(k,structuredClone(a));
   };
  }).toString()+')()'});
  const p=await ctx.newPage(),errors=[];
  p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
  const shot=async n=>{
   assert(await p.locator('#team-setup').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   if(process.env.SETUP_PNG)await p.locator('#team-setup').screenshot({path:process.env.SETUP_PNG+'/'+lang+n+'.png'});
  };
  await p.goto(url('ui/index.html').href);
  assert(await p.isHidden('#setup-invite'));
  await p.click('[data-lang='+lang+']');
  await p.waitForSelector('html[lang='+lang+']');
  await p.click('#setup-start');
  assert.equal(await p.locator('#setup-list>div').count(),2);
  assert(!/Enu/.test(await p.innerText('#setup-list')));
  await shot(1);
  await p.click('#setup-next');
  await p.selectOption('#setup-leader','Eni');
  await p.uncheck('#setup-switch');
  await p.click('#setup-next');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#team-setup',{state:'hidden'});
  assert.equal(await p.inputValue('#chef-fin'),'');
  assert(await p.isChecked('#focus-auto'));
  assert.equal(await p.evaluate(()=>writes.length),0);
  await p.click('#setup-later');
  await p.reload();
  await p.click('button[data-onglet=equipe]');
  await p.click('button[data-group=team]');
  await p.click('#setup-launch');
  assert(await p.isHidden('#setup-invite'));
  await p.click('#setup-next');
  await p.selectOption('#setup-leader','Eni');
  await p.uncheck('#setup-order');
  await shot(2);
  await p.click('#setup-next');
  await shot(3);
  assert.match(await p.innerText('#setup-summary'),/Eni/);
  await p.evaluate(()=>window.failSave=true);
  await p.click('#setup-next');
  await p.waitForSelector('#setup-error:not(:empty)');
  assert.equal(await p.inputValue('#chef-fin'),'');
  assert(await p.isChecked('#ordre-auto'));
  await p.evaluate(()=>window.failSave=false);
  await p.click('#setup-next');
  await p.waitForSelector('#team-setup',{state:'hidden'});
  const saves=await p.evaluate(()=>writes);
  assert.equal(saves.length,1);
  assert.equal(saves[0].chef_fin,'Eni');
  assert.equal(saves[0].ordre_auto,false);
  assert.equal(saves[0].focus_auto,true);
  assert.equal(saves[0].raccourci_suivant,'F2');
  assert.equal(saves[0].persos[2].actif,false);
  await p.click('#setup-launch');
  await p.click('#setup-next');
  assert.equal(await p.inputValue('#setup-leader'),'Eni');
  await p.click('#setup-next');
  await p.evaluate(()=>window.__declencher('config-maj',{...writes[0],persos:[]}));
  await p.click('#setup-next');
  assert(await p.isDisabled('#setup-next'));
  assert.equal(await p.evaluate(()=>writes.length),1);
  await p.click('#setup-refresh');
  await p.waitForSelector('#setup-list>div:nth-child(2)');
  assert.deepEqual(errors,[]);
  await ctx.close();
 }
 console.log('Setup FR/EN OK');
 }finally{await browser.close()}
})();
