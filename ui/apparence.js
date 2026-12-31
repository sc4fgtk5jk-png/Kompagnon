(() => {
  const key="apparence-v1";
  const root=document.documentElement;
  const palettes={
    infernal:["#ab82ff","#ffc07a"],
    lagon:["#38bfcb","#93f7df"],
    braise:["#fa785e","#ffcb74"],
    glacier:["#739eff","#b5deff"]
  };
  const initial={palette:"infernal",density:"standard",custom:false,color:"#ffc07a",overlays:true};
  const valid=p=>!!p && typeof p.palette==="string" && Object.hasOwn(palettes,p.palette) &&
    ["compact","standard","large"].includes(p.density) && typeof p.custom==="boolean" &&
    typeof p.overlays==="boolean" && typeof p.color==="string" && /^#[0-9a-f]{6}$/i.test(p.color);
  window.apparenceValide=valid;
  const overlay=root.className.includes("vue-");
  const field=id=>document.getElementById("look-"+id);
  function paint(p){
    const show=!overlay||p.overlays;
    const [base,accent]=palettes[p.palette];
    if(show && (p.custom || p.palette!=="infernal")){
      root.dataset.palette=p.palette;
      root.style.setProperty("--look-base",base);
      root.style.setProperty("--look-accent",p.custom?"color-mix(in srgb, "+p.color+" 42%, white)":accent);
    }else{
      delete root.dataset.palette;
      root.style.removeProperty("--look-base");
      root.style.removeProperty("--look-accent");
    }
    if(!overlay)root.dataset.density=p.density;
    if(!field("panel"))return;
    for(const b of field("panel").querySelectorAll("[data-skin]"))
      b.setAttribute("aria-pressed",String(p.palette===b.dataset.skin));
    field("density").value=p.density;
    field("custom").checked=p.custom;
    field("color").value=p.color;
    field("color").disabled=!p.custom;
    field("overlays").checked=p.overlays;
  }
  let prefs=initial;
  function read(){
    try{
      const data=JSON.parse(localStorage.getItem(key)||"null");
      prefs=valid(data)?data:initial;
    } catch { prefs=initial; }
    paint(prefs);
  }
  function change(p){
    if(!valid(p))return;
    try{
      if(p===initial)localStorage.removeItem(key);
      else localStorage.setItem(key,JSON.stringify(p));
      prefs=p;
      field("status").textContent=document.documentElement.lang==="en"?"Saved":"Enregistré";
    }catch{
      field("status").textContent="Enregistrement impossible.";
    }
    paint(prefs);
  }
  read();
  window.addEventListener("pageshow",read);
  window.addEventListener("storage",e=>{if(e.key===key||e.key===null)read()});
  if(overlay)return;
  document.addEventListener("DOMContentLoaded",()=>{
    if(!field("panel"))return;
    paint(prefs);
    for(const b of field("panel").querySelectorAll("[data-skin]")){
      const [base,accent]=palettes[b.dataset.skin];
      b.style.setProperty("--swatch",base);
      b.style.setProperty("--spark",accent);
      b.onclick=()=>change({...prefs,palette:b.dataset.skin,custom:false,color:accent});
    }
    for(const k of ["custom","overlays"])field(k).onchange=e=>change({...prefs,[k]:e.target.checked});
    field("density").onchange=e=>change({...prefs,density:e.target.value});
    field("color").oninput=e=>{
      if(/^#[0-9a-f]{6}$/i.test(e.target.value))root.style.setProperty("--look-accent","color-mix(in srgb, "+e.target.value+" 42%, white)");
    };
    field("color").onchange=e=>change({...prefs,color:e.target.value});
    field("reset").onclick=()=>change(initial);
  });
})();
