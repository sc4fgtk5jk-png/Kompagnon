const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),url=require('url').pathToFileURL;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME});try{
const ctx=await browser.newContext({viewport:{width:1250,height:840},deviceScaleFactor:3});
await ctx.route(/^https?:/,r=>r.abort());
await ctx.addInitScript({content:'('+fs.readFileSync('outils/tests-ui/stub.js','utf8').trim()+')({});'});
const p=await ctx.newPage();p.setDefaultTimeout(6000);
await p.goto(url('ui/barre.html').href);
await p.waitForSelector('#persos .perso');
await p.evaluate(()=>{
 const noms=['Ti-Brume','Ti-Kiwi','Nova','Nox'];
 config.persos=noms.map((nom,i)=>({nom,actif:true,couleur:['#ffc673','#66ffce','#c491ff','#70caff'][i]}));
 fenetres=noms.map(titre=>({titre}));actif=noms[1];config.chef_fin=noms[0];config.barre_etat='normale';afficher();
});
assert.deepEqual(await p.locator('#persos .pastille').allTextContents(),['TB','TK','N1','N2']);
assert.equal(await p.locator('.chef-hud .nom').textContent(),'Ti-Brume');
assert.equal(await p.locator('.perso.actif .nom').textContent(),'Ti-Kiwi');
if(process.env.VISUEL)await p.locator('#cadre').screenshot({omitBackground:true,path:process.env.VISUEL+'/hud.png'});
const slots=()=>p.locator('.perso').evaluateAll(nodes=>nodes.map(b=>b.getBoundingClientRect().x));
const before=await slots();
await p.evaluate(()=>{actif="Nova";afficher()});
assert.deepEqual(await slots(),before);
assert.equal(await p.innerText('#escouade strong'),'Nova');
assert.equal(await p.innerText('#escouade small'),'Ti-Brume');
await p.evaluate(()=>{for(const nom of ["Raz","Onyx","Lis","Umi"]){config.persos.push({nom,actif:true});fenetres.push({titre:nom})}afficher()});
assert.equal(await p.locator('.perso').count(),8);
assert(await p.locator('#cadre').evaluate(c=>c.scrollWidth<=c.clientWidth+1));
await p.evaluate(()=>{config.persos.splice(4);afficher()});
for(const orientation of [false,true])for(const mode of ['reduite','normale','etendue']){
 await p.evaluate(([verticale,etat])=>{config.barre_verticale=verticale;config.barre_etat=etat;afficher()},[orientation,mode]);
 assert(await p.locator('.perso .pastille').evaluateAll(nodes=>nodes.length===4&&nodes.every(n=>n.scrollWidth<=n.clientWidth+1)));
}
console.log("HUD OK");
}finally{await browser.close()}})()
