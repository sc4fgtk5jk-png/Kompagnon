// Display only. French source fields stay available for routing and clue matching.
const questEnglish=()=>localStorage.getItem('langue')==='en';
const questField=(row,key='nom')=>(questEnglish()&&row?.[key+'_en'])||row?.[key]||'';
function questNode(tag,cls,row,key='nom',fallback=''){
  const node=el(tag,cls);
  node.dataset.questLabel='';
  node.setAttribute('translate','no');
  node.updateLabel=()=>{
    const source=questField(row,key);
    node.textContent=(key==='pnj'?source:propre(source))||fallback;
    node.lang=questEnglish()&&row?.[key+'_en']?'en':'fr';
    if(questEnglish()&&!row?.[key+'_en']&&source)node.title='Original French text · English unavailable';
    else if(node.title==='Original French text · English unavailable')node.removeAttribute('title');
  };
  node.updateLabel();
  return node;
}
window.addEventListener('storage',e=>{
  if(e.key==='langue')document.querySelectorAll('[data-quest-label]').forEach(n=>n.updateLabel?.());
});
