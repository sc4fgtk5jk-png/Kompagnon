// Mesures hors jeu. Exécuter avec Node 22+ à la racine du dépôt.
const fs = require("node:fs"), vm = require("node:vm"), assert = require("node:assert/strict");
const lire = nom => fs.readFileSync("ui/" + nom, "utf8");
const avant = process.argv.includes("--reference");
async function carte() {
  let creees = 0, fermees = 0, temps = 0, requetes = 0;
  let reprise;
  const contexte = {
    clearTimeout() { reprise = undefined; },
    setTimeout(f, ms) { reprise = {f, ms}; return 1; },
    window: {}, Blob, requestAnimationFrame: f => f(), Date: {now: () => temps},
    createImageBitmap: async () => {
      creees++;
      return { close() { assert(!this.fermee); this.fermee=true; fermees++; } };
    },
  };
  const expose = 'window.sonde = { tuile, tuiles, enCours:()=>tuilesEnCours, vue:()=>{' +
    (avant ? '' : 'vueTuiles++;') + '}' + (avant ? '' : ', abonnes, viderTuiles') + ' };';
  vm.runInNewContext(lire("carte.js").replace("window.KompagnonCarte = { monter };", expose), contexte);
  const c = contexte.window.sonde;
  const invoke = async () => { requetes++; return new Uint8Array(4); };
  const attente = async () => { while (c.enCours()) await new Promise(setImmediate); };
  for (let zone=0;zone<20;zone++) {
    c.vue();
    for(let i=1;i<=60;i++) c.tuile(invoke,1,zone*60+i);
    await attente();
    for(let i=1;i<=60;i++) assert.equal(c.tuile(invoke,1,zone*60+i).fermee,undefined);
  }
  assert.equal(creees,1200);
  assert.equal(creees-fermees,avant ? 1200 : 192);
  console.log({creees,fermees,reste:c.tuiles.size});
  if (avant) return;
  c.vue();
  for(let i=1;i<=250;i++) c.tuile(invoke,0.8,i);
  await attente();
  assert.equal(c.tuiles.size,250);
  c.vue();
  c.tuile(async()=>{ throw Error("hors ligne"); },0.4,1);
  await attente();
  const demandes = requetes;
  c.tuile(invoke,0.4,1);
  assert.equal(requetes,demandes);
  assert(reprise.ms >= 30000 && reprise.ms <= 31000);
  temps += reprise.ms;
  const redessiner = () => c.tuile(invoke,0.4,1);
  c.abonnes.add(redessiner);
  reprise.f();
  c.abonnes.delete(redessiner);
  await attente();
  assert.equal(requetes,demandes+1);
  assert.equal(c.tuiles.size,192);
  c.vue();
  for(let i=1;i<=70;i++) c.tuile(invoke,0.6,i);
  c.vue();
  c.tuile(invoke,0.2,1);
  await attente();
  assert(c.tuile(invoke,0.2,1));
  assert.equal(c.enCours(),0);
  c.vue();
  for(let i=1;i<=30;i++) c.tuile(invoke,0.3,i);
  assert.equal(c.enCours(),6);
  c.viderTuiles();
  assert.equal(c.tuiles.size,0);
  // Même clé redemandée avant que le précédent décodage se termine.
  c.tuile(invoke,0.3,1);
  await attente();
  assert(c.tuile(invoke,0.3,1));
  assert.equal(creees-fermees,1);
  c.viderTuiles();
  assert.equal(creees,fermees);
}
function carnet() {
  let horloge, ajouts = 0, temps = 0;
  const fiche = {nom:"Test",debut:0,qte:5,ms:60000,prix:1};
  const json = JSON.stringify({session:fiche,archives:Array(15).fill(fiche)});
  const elements = {};
  const document = {addEventListener(){}, querySelectorAll:()=>[],createElement:()=>({}),
    getElementById:id=>elements[id]??={addEventListener(){},appendChild(){ajouts++;}}};
  vm.runInNewContext(lire("farm.js"), {
    window:{addEventListener(){}}, document, localStorage:{getItem:()=>json},
    Date:{now:()=>temps},setInterval:f=>{horloge=f;}
  });
  ajouts=0;
  for(let i=1;i<=60;i++){temps+=1000;horloge();}
  assert.equal(ajouts,avant?900:0);
  assert.match(elements["farm-rythme"].textContent,/300 \/ h/);
  console.log({ajoutsEnUneMinute:ajouts});
}
carte().then(carnet).catch(e=>{console.error(e);process.exitCode=1;});
