// Depuis la racine du dépôt. --bureau déplace uniquement la fenêtre créée par Playwright.
const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const desktop=process.argv.includes("--bureau");
const read=n=>JSON.parse(fs.readFileSync("src-tauri/src/"+n+".json","utf8"));
const fixtures={dofus:read("dofus_connus").dofus,evenements:read("evenements").evenements};
const stub=fs.readFileSync("outils/tests-ui/stub.js","utf8");
const team=["Cra","Eni","Enu","Exemple-Au-Nom-Long"].map((nom,i)=>({nom,actif:true,couleur:"#ff8844",initiative:i,raccourci:""}));
async function exercise(browser,scale){
 const width=Math.floor(1920/scale),height=Math.floor(1032/scale);
 const ctx=await browser.newContext({locale:"fr-FR",...(desktop?{viewport:null}:{viewport:{width,height},screen:{width,height},deviceScaleFactor:scale})});
 try{
  await ctx.route(/^https?:/,r=>r.abort());
  const setup=people=>{
   window.__fenetres=people.map((p,i)=>({titre:p.nom+" - Dofus",hwnd:3000+i,jeu:"Dofus"}));
   const original=window.__TAURI__.core.invoke;
   window.__TAURI__.core.invoke=async(cmd,args)=>{
    const value=await original(cmd,args);
    if(cmd==="lire_config")value.persos=people;
    return value;
   };
  };
  await ctx.addInitScript({content:"("+stub.trim()+")("+JSON.stringify(fixtures)+");("+setup+")("+JSON.stringify(team)+");"});
  const page=await ctx.newPage(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  const cdp=desktop?await ctx.newCDPSession(page):null;
  const win=desktop?await cdp.send("Browser.getWindowForTarget"):null;
  async function move(left){
   if(!desktop)return;
   await cdp.send("Browser.setWindowBounds",{windowId:win.windowId,bounds:{left,top:50,width:1120,height:840}});
   await page.waitForFunction(x=>Math.abs(window.screenX-x)<20,left);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  }
  for(const [file,sel,count] of [["index","#roster span",4],["barre","#persos .perso",4],["vignettes",".ecran",4]]){
   await page.goto(pathToFileURL("ui/"+file+".html").href);
   if(file==="index")await page.click("#home-nav");
   await page.locator(sel).nth(count-1).waitFor();
   const results=[];
   for(const left of desktop?[100,2020,100]:[0]){
    await move(left);
    const info=await page.evaluate(selector=>{
     const root=document.querySelector("#cadre")||document.documentElement;
     const r=root.getBoundingClientRect();
     const rects=Array.from(document.querySelectorAll(selector),n=>n.getBoundingClientRect());
     return {x:screenX,dpr:devicePixelRatio,w:Math.ceil(r.width),h:Math.ceil(r.height),count:rects.length,
       overflow:document.documentElement.scrollWidth>innerWidth+1,visible:rects.every(t=>t.width>0&&t.height>0)};
    },sel);
    console.log(file,JSON.stringify(info));
    assert.equal(info.count,count);assert(info.visible);assert.equal(info.dpr,scale);assert(!info.overflow);
    results.push([info.w,info.h]);
   }
   assert.deepEqual(results.at(-1),results[0]);
   if(file!=="vignettes")continue;
   for(const vertical of [false,true])for(const size of [120,220,480])for(const zoom of [1,1.3]){
    await page.evaluate(async({vertical,size,zoom})=>{
     window.__declencher("taille-jeu",zoom);
     const cfg=await window.__TAURI__.core.invoke("lire_config");
     window.__declencher("config-maj",{...cfg,vignettes_verticale:vertical,vignettes_taille:size});
    },{vertical,size,zoom});
    await page.waitForFunction(()=>window.__appels.some(a=>a[0]==="placer_vignettes"));
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    for(const hover of [false,true]){
    if(hover){
     await page.locator(".vignette").first().dispatchEvent("mouseenter");
     await page.waitForSelector(".vignette.zoom");
     await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    }
    const box=await page.evaluate(()=>{
     const [w,h]=[screen.availWidth,screen.availHeight];
     const {largeur,hauteur}=window.__appels.filter(a=>a[0]==="ajuster_vignettes").at(-1)[1];
     const {cases}=window.__appels.filter(a=>a[0]==="placer_vignettes").at(-1)[1];
     return {w,h,largeur,hauteur,inside:cases.length===4&&cases.every(c=>c.x>=0&&c.y>=0&&c.x+c.largeur<=largeur*devicePixelRatio&&c.y+c.hauteur<=hauteur*devicePixelRatio)};
    });
    assert(box.inside && box.largeur<=box.w && box.hauteur<=box.h, JSON.stringify({scale,vertical,size,zoom,hover,box}));
    if(hover){
      await page.locator("#liste").dispatchEvent("mouseleave");
      await page.waitForSelector(".vignette.zoom",{state:"detached"});
    }
    }
    assert.equal(await page.evaluate(()=>taille()),size);
   }
  }
  assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,headless:!desktop});
 try{for(const scale of desktop?[1]:[1,1.25,1.5])await exercise(browser,scale);}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
