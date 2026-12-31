// Test du ZIP officiel sur un bureau Windows GitHub vierge, jamais sur le PC du joueur.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawn,execFileSync} = require("node:child_process");
const {setTimeout: pause} = require("node:timers/promises");
const {chromium} = require("playwright");
const env = process.env;
assert(env.GITHUB_ACTIONS==="true" && env.RUNNER_ENVIRONMENT==="github-hosted" && process.platform==="win32");
const dir = path.join(env.APPDATA,"fr.organiseurdofus.app");
const downloads = path.join(env.USERPROFILE,"Downloads");
const version = require("../../src-tauri/tauri.conf.json").version;
const exe = path.join(env.RUNNER_TEMP,"portable","Tizécaille.exe");
const read = file=>JSON.parse(fs.readFileSync(file,"utf8"));
const write = (file,data)=>fs.writeFileSync(file,JSON.stringify(data));
const copies = ()=>fs.readdirSync(downloads).filter(n=>/^Kompagnon-avant-import-.*\.json$/.test(n));
let step = "initialisation", browser;
function phase(s){step=s; console.log(s);}
function pid(){
  return execFileSync("pwsh",["-NoProfile","-Command",
    "(Get-Process Tizécaille -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:EXE_TEST -and $_.Responding -and $_.MainWindowHandle }).Id; exit 0"],
    {env:{...env,EXE_TEST:exe},encoding:"utf8"}).trim();
}
async function connect(previous=""){
  const limit = Date.now()+60000;
  let p, current;
  while(Date.now()<limit){
    await pause(1000);
    current=pid();
    if(!current || current===previous) continue;
    try{
      browser=await chromium.connectOverCDP("http://127.0.0.1:19461",{timeout:3500});
      for(const page of browser.contexts().flatMap(c=>c.pages())){
        if(await page.locator("#profil-export").count()){p=page; break;}
      }
      if(p)break;
    } catch {}
    if(browser?.isConnected())await browser.close();
  }
  assert(p,"WebView2 principale introuvable, PID "+current);
  assert.notEqual(current,previous);
  p.setDefaultTimeout(12000);
  await p.waitForTimeout(2000);
  await p.locator('#onglets [data-onglet="reglages"]').click();
  await p.locator('#groups [data-group="maj"]').click();
  await p.locator("#profil-export").waitFor();
  return {p,current};
}
async function snapshot(p){
  await p.click("#profil-export");
  await p.waitForFunction(()=>document.querySelector("#profil-status").textContent.startsWith("Profil enregistré dans "));
  const file=(await p.textContent("#profil-status")).slice("Profil enregistré dans ".length);
  assert.equal(path.dirname(file).toLowerCase(),downloads.toLowerCase());
  return read(file);
}
async function preview(p,file){
  await p.locator("#profil-file").setInputFiles(file);
  await p.locator("#profil-preview").waitFor();
}
async function restore({p,current},file,expected){
  const before=copies();
  await preview(p,file);
  await p.click("#profil-apply").catch(e=>{if(!p.isClosed() && browser.isConnected())throw e;});
  const next=await connect(current);
  const added=copies().filter(n=>!before.includes(n));
  assert.equal(added.length,1);
  const backup=path.join(downloads,added[0]);
  assert.deepEqual(read(backup),expected);
  return {...next,backup};
}
async function run(){
  assert(!fs.existsSync(dir));
  const fresh=env.CIBLE_VIERGE==="1";
  fs.mkdirSync(downloads,{recursive:true});
  assert.equal(copies().length,0);
  const config=path.join(dir,"config.json");
  if(!fresh){
  fs.mkdirSync(dir);
  write(config,{maj_auto:false,persos:[{nom:"Essai-A"},{nom:"Essai-B"}],opacite_barre:86});
  write(path.join(dir,"progression.json"),{"Essai-A":{faits:[1]},"Essai-B":{faits:[2]}});
  }
  const child=spawn(exe,[],{cwd:path.dirname(exe),stdio:"ignore",env:{...env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:"--remote-debugging-address=127.0.0.1 --remote-debugging-port=19461"}});
  child.unref();
  phase("ouverture");
  const first=await connect();
  const p=first.p;
  const transfer=path.join(env.RUNNER_TEMP,"export-fictif.json");
  if(fresh){
    phase("profil vierge");
    const empty=await snapshot(p);
    assert.equal(empty.reglages.persos.length,0);
    const original=read(transfer);
    phase("import sur le second PC");
    const next=await restore(first,transfer,empty);
    assert.deepEqual(await snapshot(next.p),original);
    assert.deepEqual(read(path.join(dir,"progression.json")),original.fichiers["progression.json"]);
    phase("retour au profil vierge");
    const back=await restore(next,next.backup,original);
    assert.deepEqual(await snapshot(back.p),empty);
    return;
  }
  await p.evaluate(()=>{
    localStorage.setItem("plan-v1/Essai-A",JSON.stringify({ids:[10],order:[]}));
    localStorage.setItem("metier-stock/Essai",JSON.stringify({123:4}));
    localStorage.setItem("formations-v1",JSON.stringify([{nom:"Duo",membres:["Essai-A","Essai-B"]}]));
    localStorage.setItem("succes-v1/Essai-A","[37,9104]");
    localStorage.setItem("bilan-v1",JSON.stringify([{jour:"2026-01-15",activite:"Donjon",perso:"Essai-A",minutes:60,gains:25000,frais:4000}]));
    localStorage.setItem("panier-v1/Par défaut",JSON.stringify([{id:289,nom:"Blé",quantite:8}]));
    localStorage.setItem("equipements-v1",JSON.stringify({A:[],B:[],low:true,diff:false}));
    localStorage.setItem("apparence-v1",JSON.stringify({palette:"lagon",density:"compact",custom:false,color:"#93f7df",overlays:true}));
    localStorage.setItem("temoin-local","intact");
  });
  phase("export initial");
  const a=await snapshot(p);
  assert.equal(a.reglages.persos.length,2);
  const exported=(await p.textContent("#profil-status")).slice("Profil enregistré dans ".length);
  fs.copyFileSync(exported,transfer);
  assert(a.outils["plan-v1/Essai-A"]);
  assert.equal(JSON.parse(a.outils["bilan-v1"])[0].gains,25000);
  assert.equal(a.outils["succes-v1/Essai-A"],"[37,9104]");
  assert.deepEqual(JSON.parse(a.outils["formations-v1"])[0].membres,["Essai-A","Essai-B"]);
  assert.equal(JSON.parse(a.outils["panier-v1/Par défaut"])[0].quantite,8);
  assert.equal(JSON.parse(a.outils["equipements-v1"]).low,true);
  assert.equal(JSON.parse(a.outils["apparence-v1"]).palette,"lagon");
  assert(!Object.hasOwn(a.outils,"temoin-local"));
  const b=structuredClone(a);
  b.reglages.opacite_barre=76;
  b.reglages.persos[1].nom="Essai-C";
  b.fichiers["progression.json"]={"Essai-A":{faits:[3]},"Essai-C":{faits:[4]}};
  b.fichiers["notes-persos.json"]={"Essai-C":"Rendez-vous à Astrub"};
  b.outils["plan-v1/Essai-C"]=JSON.stringify({ids:[20],order:[]});
  delete b.outils["plan-v1/Essai-A"];
  delete b.outils["formations-v1"];
  delete b.outils["bilan-v1"];
  delete b.outils["apparence-v1"];
  delete b.outils["equipements-v1"];
  delete b.outils["panier-v1/Par défaut"];
  delete b.outils["succes-v1/Essai-A"];
  b.outils["metier-stock/Essai"]=JSON.stringify({123:9});
  const file=path.join(env.RUNNER_TEMP,"cible.json");
  write(file,b);
  for(const [label,content,message] of [
    ["composition invalide",JSON.stringify({...b,outils:{"formations-v1":"[{}]"}}),"Composition d’équipe invalide"],
    ["succès invalides",JSON.stringify({...b,outils:{"succes-v1/Essai-A":"[1,1]"}}),"Suivi des succès invalide"],
    ["bilan invalide",JSON.stringify({...b,outils:{"bilan-v1":"[{}]"}}),"Bilan de sessions invalide"],
    ["panier invalide",JSON.stringify({...b,outils:{"panier-v1/Test":"[{}]"}}),"Panier invalide"],
    ["comparatif invalide",JSON.stringify({...b,outils:{"equipements-v1":"{}"}}),"Comparatif invalide"],
    ["apparence invalide",JSON.stringify({...b,outils:{"apparence-v1":"{}"}}),"Apparence invalide"],
    ["fichier tronqué",JSON.stringify(b).slice(0,-4),"illisible ou tronqué"],
    ["version incompatible",JSON.stringify({...b,version:999}),"Version de profil incompatible"]
  ]){
    phase(label);
    const invalid=path.join(env.RUNNER_TEMP,"refus-"+content.length+".json");
    fs.writeFileSync(invalid,content);
    await p.locator("#profil-file").setInputFiles(invalid);
    await p.waitForFunction(msg=>document.querySelector("#profil-status").textContent.includes(msg),message);
    assert(await p.locator("#profil-preview").isHidden());
    assert.equal(copies().length,0);
    assert.equal(pid(),first.current);
    assert.deepEqual(await snapshot(p),a);
  }
  phase("annulation");
  await preview(p,file);
  assert.match(await p.textContent("#profil-summary"),/Noms communs • Essai-A/);
  await p.click("#profil-cancel");
  assert.deepEqual(await snapshot(p),a);
  assert.equal(copies().length,0);
  phase("premier redémarrage");
  const second=await restore(first,file,a);
  phase("comparaison B");
  assert.deepEqual(await snapshot(second.p),b);
  assert.deepEqual(read(path.join(dir,"progression.json")),b.fichiers["progression.json"]);
  assert.deepEqual(read(path.join(dir,"notes-persos.json")),b.fichiers["notes-persos.json"]);
  assert.equal(read(config).opacite_barre,76);
  assert.equal(read(config).maj_auto,false);
  assert.equal(await second.p.evaluate(()=>localStorage.getItem("temoin-local")),"intact");
  phase("retour par copie de secours");
  const third=await restore(second,second.backup,b);
  phase("comparaison A");
  assert.deepEqual(await snapshot(third.p),a);
  assert.deepEqual(read(path.join(dir,"progression.json")),a.fichiers["progression.json"]);
  assert.deepEqual(read(path.join(dir,"notes-persos.json")),a.fichiers["notes-persos.json"]);
  assert.equal(read(config).opacite_barre,86);
  assert.equal(read(config).maj_auto,false);
  assert.equal(await third.p.evaluate(()=>localStorage.getItem("temoin-local")),"intact");
  assert.equal(new Set([first.current,second.current,third.current]).size,3);
  console.log("Deux redémarrages et deux copies vérifiés, profil initial retrouvé.");
}
run().then(()=>process.exit(0)).catch(e=>{
  console.error("::error::"+step+" — "+String(e.message).slice(0,600).replace(/[\r\n]/g," "));
  process.exit(1);
});
