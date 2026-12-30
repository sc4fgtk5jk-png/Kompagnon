// Exécuter depuis la racine avec Node 22 et curl. --refresh renouvelle les pages.
const fs=require('node:fs'), {execFileSync}=require('node:child_process');
const dir='audit-cache/';
fs.mkdirSync(dir,{recursive:true});
function get(name,path){
 const file=dir+name+'.json';
 if(!fs.existsSync(file)||process.argv.includes('--refresh')){
  const raw=execFileSync('curl.exe',['-gfsSL','--retry','3','https://api.dofusdb.fr/'+path],{maxBuffer:32e6});
  JSON.parse(raw); fs.writeFileSync(file,raw);
 }
 return JSON.parse(fs.readFileSync(file));
}
const qs=[];let total;
do{
 const p=get('q'+qs.length/50,'quests?$limit=50&$skip='+qs.length+'&$sort%5Bid%5D=1');
 total??=p.total;
 if(total!==p.total||p.skip!==qs.length||!p.data.length)throw Error('Pagination incomplète');
 qs.push(...p.data);
}while(qs.length<total);
if(new Set(qs.map(q=>q.id)).size!==total)throw Error('Identifiants dupliqués');
const rows=[],ids=new Set();
for(const q of qs){
 for(const s of q.startPosition||[])if(s.mapId>0)ids.add(s.mapId);
 for(const e of q.steps)for(const o of e.objectives){
 const mid=o.mapId>0?o.mapId:Number(o.text.fr.match(/\{map,(\d+)\}/)?.[1]||0);
 if(mid)ids.add(mid);
 rows.push({q,e,o,mid});
 }}
const maps=new Map(),list=[...ids].sort((a,b)=>a-b);
for(let i=0;i<list.length;i+=20){
 const part=list.slice(i,i+20);
 const query=part.map((id,j)=>'id[$in]['+j+']='+id).join('&');
 const page=get('m'+require('crypto').createHash('sha256').update(query).digest('hex').slice(0,16),'map-positions?$limit=50&'+query);
 if(page.total!==page.data.length||page.data.some(m=>!part.includes(m.id)))throw Error('Filtre carte incorrect');
 for(const m of page.data)maps.set(m.id,m);
}
console.log({total,cartes:maps.size,demandes:list.length});
fs.writeFileSync(dir+'cartes.json',JSON.stringify([...maps.values()]));
