const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:800,height:720}});
await ctx.route(/^https?:/,r=>r.abort());
const fixtures={dofus:require('../../src-tauri/src/dofus_connus.json').dofus,evenements:require('../../src-tauri/src/evenements.json').evenements};
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')('+JSON.stringify(fixtures)+');'});
const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
await p.goto(url('ui/index.html').href);
const prompt=p.locator('#welcome-language');
await prompt.waitFor({state:'visible'});
if(process.env.VISUEL)await prompt.screenshot({path:process.env.VISUEL+'/langue.png'});
await p.setViewportSize({width:533,height:640});
assert(await prompt.evaluate(e=>e.clientWidth>=e.scrollWidth));
await p.click('[data-lang=en]');
await p.waitForSelector('html[lang=en]');
assert(await prompt.isHidden());
assert.equal(await p.inputValue('#langue'),'en');
assert.match(await p.textContent('#onglets'),/Settings/);
await p.reload();
assert(await prompt.isHidden());
assert.equal(await p.inputValue('#langue'),'en');
await p.evaluate(()=>{const s=document.querySelector('#langue');s.value='fr';s.dispatchEvent(new Event('change'))});
await p.waitForSelector('html[lang=fr]');
assert(await prompt.isHidden());
await p.evaluate(()=>localStorage.removeItem('langue'));await p.reload();
await p.click('[data-lang=fr]');await p.reload();
assert(await prompt.isHidden());assert.equal(await p.inputValue('#langue'),'fr');
assert.deepEqual(errors,[]);console.log('FR/EN OK');
}finally{await browser.close()}})()
