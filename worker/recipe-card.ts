// A self-contained MCP Apps resource. Recipe strings are always rendered as text.
export const recipeCard = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root{color-scheme:light dark;--ink:#30271f;--muted:#6b5b4b;--paper:#fffbf3;--accent:#974220;--rule:#e6d9c6}
@media(prefers-color-scheme:dark){:root{--ink:#fff5e6;--muted:#d9c5ac;--paper:#231d18;--accent:#ffb488;--rule:#514338}}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
[hidden]{display:none}main{padding:18px;max-width:640px;margin:auto}
header,nav,li{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
header{font:italic bold 23px Georgia;color:var(--accent)}
small,#status,aside{font:13px/1.5 system-ui;color:var(--muted)}
h1{font: bold clamp(24px,6vw,32px)/1.1 Georgia;margin:12px 0}
nav{align-items:center;flex-wrap:wrap;margin:16px 0}
button{font:inherit;font-weight:600;color:var(--accent);cursor:pointer}
button{min-width:44px;min-height:44px;padding:6px;border:1px solid var(--rule);border-radius:12px;background:none}
button[aria-pressed=true]{color:var(--paper);background:var(--accent)}
button:disabled{opacity:.55}
#copy{width:100%;background:var(--accent);color:var(--paper);margin:0 0 8px}
ul{padding:0}li{padding:8px 0;border-top:1px solid var(--rule)}
strong{flex-shrink:0;max-width:46%;text-align:right;font-variant-numeric:tabular-nums}
.views{display:flex;border-bottom:1px solid var(--rule);gap:16px;margin-top:6px}
.views button{border:none;border-radius:0;padding:0;background:none;color:var(--muted)}
.views button[aria-pressed=true]{box-shadow:inset 0 -3px var(--accent);color:var(--accent)}
ul{margin:0}li:first-child{border:none}h2{font: bold 19px Georgia;margin-bottom:4px}
p{margin:4px 0 14px}aside{margin:8px 0}#status:empty{display:none}
</style></head><body>
<main><header>Mise <small id="source"></small></header>
<h1 id="title">Opening recipe…</h1>
<p id="description"></p>
<nav hidden id="batch"><b id="yield"></b><div>
<button data-factor=".5">½×</button> <button data-factor="1">1×</button> <button data-factor="2">2×</button>
</div></nav>
<button id="copy" hidden>Save a private copy</button>
<div role="status" id="status"></div>
<div id="views" class="views" hidden>
<button aria-controls="ingredients" aria-pressed="true">Ingredients</button>
<button aria-controls="method" aria-pressed="false">Method</button>
</div>
<ul id="ingredients"></ul><section hidden id="method"></section><aside id="warnings"></aside></main>
<script>
const el = id => document.getElementById(id);
const buttons = Array.from(document.querySelectorAll("button[data-factor]"));
const views=Array.from(document.querySelectorAll(".views button"));
views.forEach(button=>button.onclick=()=>{
  views.forEach(other=>{
    other.setAttribute("aria-pressed",other===button);
    el(other.getAttribute("aria-controls")).hidden=other!==button;
  });
});
const node = (tag,text) => { const n=document.createElement(tag); n.textContent=text; return n };
let sequence=0, current, active, origin="*";
function send(method,params,request=true){
  const id=request ? ++sequence : undefined;
  parent.postMessage({jsonrpc:"2.0",...(request?{id}:{}),method,params},origin);
  return id;
}
function finish(message){
  active=undefined;
  buttons.forEach(b=>b.disabled=false);
  el("copy").disabled=false;
  el("status").textContent=message;
}
function render(result){
  const data=result?.structuredContent, card=result?._meta?.card;
  if(result?.isError || !data?.recipe || !card){
    finish(result?.content?.[0]?.text || "Could not load this batch.");
    return;
  }
  current=data;
  const r=data.recipe;
  el("source").textContent=data.from==="public"?"Public recipe":"Private draft";
  el("title").textContent=r.title;
  el("description").textContent=r.description || "";
  el("batch").hidden=false;
  el("copy").hidden=result._meta.canCopy!==true || data.saved;
  el("yield").textContent="Makes "+card.yield;
  buttons.forEach(b=>b.setAttribute("aria-pressed",Number(b.dataset.factor)===data.multiplier));
  el("ingredients").replaceChildren(...r.ingredients.map((i,n)=>{
    const li=node("li","");
    const label=[i.name,i.note,i.optional?"optional":"",i.scaling==="fixed"?"fixed":""].filter(Boolean).join(" · ");
    li.append(node("span",label),node("strong",card.amounts[n]));
    return li;
  }));
  el("warnings").textContent=data.warnings.join(" ");
  el("views").hidden=false;
  views[0].textContent="Ingredients · "+r.ingredients.length;
  views[1].textContent="Method · "+r.steps.length;
  document.querySelector("section").replaceChildren(...r.steps.flatMap((s,n)=>[
    node("h2",(n+1)+". "+s.title),node("p",card.directions[n])
  ]));
  finish(data.saved?"Saved privately · revision "+data.revision:"Preview · "+Number(data.multiplier.toPrecision(5))+"× original");
}
function call(name,args){
  if(!current || active) return;
  const saving=name==="save_recipe_copy";
  buttons.forEach(other=>other.disabled=true);
  el("copy").disabled=true;
  el("status").textContent=saving?"Saving privately…":"Adjusting…";
  const id=active=send("tools/call",{name,arguments:args});
  setTimeout(()=>{
    if(active!==id)return;
    if(saving)el("copy").hidden=true;
    finish(saving?"Save unconfirmed. Check My recipes before trying again.":"No response. Try again.");
  },saving?90000:15000);
}
el("copy").onclick=()=>{
  if(!current || el("copy").hidden)return;
  const {from,id,revision,multiplier}=current;
  call("save_recipe_copy",{from,id,revision,multiplier});
};
buttons.forEach(b=>b.onclick=()=>{
  if(current)call(current.from==="public"?"preview_recipe":"preview_my_recipe",
    {id:current.id,multiplier:Number(b.dataset.factor)});
});
window.addEventListener("message",e=>{
  if(e.source!==parent || e.data?.jsonrpc!=="2.0" || (origin!=="*" && e.origin!==origin))return;
  const msg=e.data;
  if(msg.id===init && msg.result){
    if(e.origin!=="null") origin=e.origin;
    send("ui/notifications/initialized",{},false);
  }else if(msg.method==="ui/notifications/tool-result")render(msg.params);
  else if(active && msg.id===active){
    render(msg.result);
    if(!msg.result?.isError && msg.result?.structuredContent?.recipe && current){
      const {from,id,revision,multiplier,saved}=current;
      send("ui/update-model-context",{structuredContent:{from,id,revision,multiplier,saved}});
    }
  }
});
const init=send("ui/initialize",{appInfo:{name:"mise",version:"0.1.0"},appCapabilities:{},protocolVersion:"2026-01-26"});
</script></body></html>`;
