const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:980,height:850}}),errors=[];
await ctx.route(/^https?:/,r=>r.abort());
const fixtures={dofus:require('../../src-tauri/src/dofus_connus.json').dofus,evenements:require('../../src-tauri/src/evenements.json').evenements};
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')('+JSON.stringify(fixtures)+');'+
'('+(()=>{const api=window.__TAURI__?.core;if(api){const old=api.invoke;api.invoke=(k,...args)=>k==='verifier_maj'?Promise.resolve(null):old(k,...args)}}).toString()+')();'});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));ctx.setDefaultTimeout(6000);
await p.goto(url('ui/index.html').href);
for(const lang of ['fr','en']){
 await p.evaluate(l=>localStorage.setItem('langue',l),lang);
 await p.reload();
 await p.waitForSelector('html[lang='+lang+']');
 for(const tab of ['quetes','donjons','equipe','reglages','outils']){
  await p.click('#onglets [data-onglet='+tab+']');
  const groups=p.locator('#groups button');
  const keys=await groups.evaluateAll(bs=>bs.map(b=>b.dataset.group));
  assert(keys.length>=2);
  assert.equal(await groups.locator('svg path[d]').count(),keys.length);
  for(const key of keys){
   await p.click('#groups [data-group="'+key+'"]');
   assert.equal(await p.locator('#groups [aria-pressed=true]').getAttribute('data-group'),key);
   for(const width of [533,640,800,1024,1130,1280]){
    await p.setViewportSize({width,height:720});
    const overflow=await p.evaluate(()=>[...document.querySelectorAll('#groups,#groups button,.calc-card,.calc-pair,.minu-modele,.replie h2,.form-field')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.id||e.className));
    assert.deepEqual(overflow,[],lang+' '+key+' '+width+' '+overflow);
    if(process.env.LAYOUT_PNG && lang==='fr' && [533,1280].includes(width) && ['affichage','minuteurs','calculateurs','combat'].includes(key))
      await p.screenshot({path:process.env.LAYOUT_PNG+'/'+key+width+'.png',animations:'disabled'});
   }
  }
 }
 for(const width of [533,1280]){
   await p.setViewportSize({width,height:600});
   const cards=await p.locator('.calc-card').evaluateAll(nodes=>nodes.map(e=>e.getBoundingClientRect().top));
   assert.equal(cards.length,2);
   assert.equal(cards[0]===cards[1],width===1280);
   await p.focus('#calc-res-pc');
   await p.keyboard.press('Tab');
   await p.waitForFunction(()=>document.activeElement.id==='calc-res-fixe'&&
     document.activeElement.getBoundingClientRect().bottom<=document.querySelector('.pied').getBoundingClientRect().top);
 }
 await p.fill('#calc-degats','2000');
 assert.match((await p.textContent('#calc-degats-resultat')).replace(/\s|,/g,''),/1600/);
 await p.fill('#calc-degats','1000');
}
assert.deepEqual(errors,[]);
console.log('Navigation and tools OK · 2 languages, 6 widths');
}finally{await browser.close()}})();
