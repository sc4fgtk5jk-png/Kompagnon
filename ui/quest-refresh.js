// Initial rendering stays with each panel. Only repeat reads when visible.
window.refreshQuestPanel=(id,refresh)=>{
  const panel=document.getElementById(id);
  const parent=panel.closest('[data-panneau]');
  let timer=null;
  const visible=()=>!document.hidden && !parent.hidden && panel.getClientRects().length>0;
  function tick(){
    if(visible())refresh();
  }
  function sync(){
    if(!visible()){
      clearInterval(timer);
      timer=null;
    }else if(timer===null){
      timer=setInterval(tick,15000);
      tick();
    }
  }
  const observer=new MutationObserver(sync);
  observer.observe(parent,{attributes:true,attributeFilter:['hidden']});
  observer.observe(panel,{attributes:true,attributeFilter:['class','hidden']});
  observer.observe(document.body,{attributes:true,attributeFilter:['class']});
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('focus',tick);
  if(visible())timer=setInterval(tick,15000);
};
