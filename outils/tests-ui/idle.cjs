const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME});
 try{
  const ctx=await browser.newContext();
  await ctx.route(/^https?:/,r=>r.abort());
  await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});'});
  const p=await ctx.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.clock.install();
  await p.goto(pathToFileURL('ui/index.html').href);
  await p.waitForSelector('#home-nav');
  await p.click('#home-nav');
  const reads=()=>p.evaluate(()=>window.__appels.filter(a=>a[0]==='lire_progression').length);
  const start=await reads();
  for(let i=0;i<4;i++)await p.clock.fastForward(15050);
  const idle=await reads()-start;
  console.log('Home, 60s:',idle);
  assert.equal(idle,0);
  await p.click('button[data-onglet=quetes]');
  await p.click('[data-group=dofus]');
  await p.waitForSelector('.dofus-carte');
  const shown=await reads();
  await p.clock.fastForward(15100);
  assert((await reads())>shown);
  await p.click('#home-nav');
  const paused=await reads();
  await p.clock.fastForward(16000);
  assert.equal(await reads(),paused);
  await p.click('button[data-onglet=quetes]');
  await p.waitForFunction(count=>window.__appels.filter(a=>a[0]==='lire_progression').length>count,paused);
  assert.deepEqual(errors,[]);
  console.log('Quest refresh resumes on return');
 }finally{await browser.close()}
})();
