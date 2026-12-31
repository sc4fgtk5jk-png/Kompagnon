// Translate display labels only. Remember originals per node so changing language
// leaves in-progress forms, active timers and window state intact.
(()=>{
  const attrs=['title','aria-label','placeholder'];
  const skip='script,style,textarea,[contenteditable=true],[translate=no],.nom,.session-nom,.l-nom,.chip,#perso,#plan-who,.barre-persos,.nom-perso';
  const originals=new WeakMap();
  const heading=document.querySelector('title');
  let english=false;
  function paint(node,attr){
    const value=attr?node.getAttribute(attr):node.nodeValue;
    if(!value||!value.trim())return;
    const prev=originals.get(node)?.[attr];
    if(prev&&prev.output===value){
      if(english)return;
      if(attr)node.setAttribute(attr,prev.input);else node.nodeValue=prev.input;
      delete originals.get(node)[attr];
      return;
    }
    if(!english)return;
    const key=value.trim().replace(/\s+/g,' ');
    const text=window.translateControl(key);
    if(text===key)return;
    const output=value.slice(0,value.indexOf(value.trim()))+text+value.match(/\s*$/)[0];
    if(!originals.has(node))originals.set(node,Object.create(null));
    originals.get(node)[attr]={input:value,output};
    if(attr)node.setAttribute(attr,output);else node.nodeValue=output;
  }
  function visit(n){
    if(n.nodeType===3){paint(n,'');return;}
    if(n.nodeType!==1||n.matches('script,style,textarea,[translate=no]'))return;
    for(const a of attrs)paint(n,a);
    if(n.matches(skip)||n.matches('option:not([value])'))return;
    for(const child of n.childNodes)visit(child);
  }
  const observer=new MutationObserver(records=>{
    for(const r of records){
      const target=r.target.nodeType===3?r.target.parentElement:r.target;
      if(!target)continue;
      if(target.closest(skip)&&r.type!=="attributes")continue;
      if(r.type==='attributes')paint(target,r.attributeName);
      else if(r.type==='characterData')paint(r.target,'');
      else for(const child of r.addedNodes)visit(child);
    }
  });
  function apply(lang){
    observer.disconnect();
    english=lang==='en';
    document.documentElement.lang=english?'en':'fr';
    visit(document.body);
    if(heading)visit(heading);
    if(english)observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attrs});
  }
  if(localStorage.getItem('langue')==='en')apply('en');
  window.addEventListener('storage',e=>{if(e.key==='langue')apply(e.newValue)});
})();
