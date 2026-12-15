import type { Deck } from "./schema";
import { notices, renderSlides, styles } from "./render";
import type { ThemeName } from "./theme";

// Presentation mode and standalone HTML export in one file. The same file opened with #presenter is the presenter view.
const css = `
html,body{height:100%;overflow:hidden;background:#000}
#cur,#nextbox{position:relative;overflow:hidden}
#cur{height:100%;cursor:pointer}
.canvas{position:absolute;left:50%;top:50%;width:1920px;height:1080px;transform:translate(-50%,-50%) scale(var(--s,1))}
#deck .slide:not(.on){display:none}
#bar{position:fixed;left:0;bottom:0;width:100%;height:6px}
#bar i{display:block;height:100%;width:0;background:#fff;opacity:.55;transition:width .2s}
aside{display:none}
.presenter{display:grid;grid-template:minmax(0,1fr)/3fr 2fr;gap:32px;padding:32px;background:#16181d;color:#f1f3f7;font:24px/1.5 system-ui,sans-serif}
.presenter #cur{cursor:default}
.presenter aside{display:flex;flex-direction:column;gap:20px;min-height:0}
.presenter #nextbox{flex:none;aspect-ratio:16/9;background:#000}
#next:empty::after{content:"Ende der Präsentation";position:absolute;inset:0;display:grid;place-items:center;color:#9aa3b5;font:48px system-ui,sans-serif}
#meta{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums;color:#9aa3b5}
#meta b{color:#f1f3f7}
#notes{flex:1;overflow:auto;white-space:pre-wrap}
aside h2{font:600 16px system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#9aa3b5}
`;

// Plain ES5-style browser code as a string: no bundler step, nothing for tsx to rewrite.
const script = `(function(){
var $=function(id){return document.getElementById(id)},slides=[].slice.call(document.querySelectorAll("#deck .slide")),
  notes=JSON.parse($("notes-data").textContent),presenter=/presenter/.test(location.hash),peer=presenter?window.opener:null,i=-1,start=Date.now();
var two=function(n){return (n<10?"0":"")+n};
function fit(){[].forEach.call(document.querySelectorAll(".canvas"),function(c){var p=c.parentElement;c.style.setProperty("--s",Math.min(p.clientWidth/1920,p.clientHeight/1080))})}
function tick(){var s=Math.floor((Date.now()-start)/1000);$("clock").textContent=new Date().toLocaleTimeString("de-DE");$("timer").textContent=two(Math.floor(s/60))+":"+two(s%60);
  // A reloaded main window has lost its peer; this tells it once a second who to talk to.
  if(peer&&!peer.closed)peer.postMessage({hello:1},"*")}
function go(n,remote){
  n=Math.max(0,Math.min(slides.length-1,n));if(n===i)return;i=n;
  slides.forEach(function(s,k){s.classList.toggle("on",k===i)});
  $("bar").firstChild.style.width=(i+1)/slides.length*100+"%";
  // location.replace keeps the deep link in sync without filling the history (and works on file://).
  location.replace((presenter?"#presenter&":"#")+"slide="+(i+1));
  if(presenter){
    $("next").replaceChildren.apply($("next"),slides[i+1]?[slides[i+1].cloneNode(true)]:[]);
    $("notes").textContent=notes[i]||"Keine Notizen zu dieser Folie.";
    $("count").textContent="Folie "+(i+1)+" von "+slides.length;
  }
  if(!remote&&peer&&!peer.closed)peer.postMessage({slide:i},"*");
}
function fromHash(){var m=/slide=(\\d+)/.exec(location.hash);go(m?m[1]-1:Math.max(i,0))}
if(presenter){document.body.className="presenter";document.title="Referentenansicht · "+document.title;tick();setInterval(tick,1000)}
addEventListener("resize",fit);addEventListener("hashchange",fromHash);
// file:// pages have an opaque origin, so BroadcastChannel is unreliable: opener and child talk via postMessage.
// Taking e.source as peer re-links the two windows after one of them was reloaded.
addEventListener("message",function(e){
  if(!e.data)return;
  if(e.data.hello){if(peer!==e.source){peer=e.source;peer.postMessage({slide:i},"*")}}
  // source is null when the sender reloaded right after sending: keep the old peer, or the presenter never says hello again.
  else if(typeof e.data.slide==="number"){peer=e.source||peer;go(e.data.slide,true)}
});
addEventListener("keydown",function(e){
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  var k=e.key.length===1?e.key.toLowerCase():e.key;
  if(k==="ArrowRight"||k==="ArrowDown"||k==="PageDown"||k===" ")go(i+1);
  else if(k==="ArrowLeft"||k==="ArrowUp"||k==="PageUp")go(i-1);
  else if(k==="Home")go(0);
  else if(k==="End")go(slides.length-1);
  else if(k==="f"){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen()}
  else if(k==="p"&&!presenter)peer=window.open(location.href.split("#")[0]+"#presenter&slide="+(i+1),"slide-studio-presenter","width=1400,height=800");
  else return;
  e.preventDefault();
});
if(!presenter)$("cur").addEventListener("click",function(e){go(i+(e.clientX<innerWidth/3?-1:1))});
fit();fromHash();
})();`;

/** One self-contained HTML file: slides scaled to the window, keyboard/click navigation, presenter view via P. */
export function renderPlayer(deck: Deck, themeName: ThemeName, images: Record<string, string> = {}): string {
  // "<" escaped so slide text can never close the script element.
  const notes = JSON.stringify(deck.slides.map(s => s.notes)).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${deck.slides[0].title.replace(/[<&]/g, "")}</title><style>${styles(themeName)}${css}</style></head><body>`
    + `<main id="cur"><div class="canvas" id="deck">${renderSlides(deck, themeName, images).join("")}</div></main>`
    + `<aside><h2>Nächste Folie</h2><div id="nextbox"><div class="canvas" id="next"></div></div><div id="meta"><span id="count"></span><span><b id="clock"></b> · <span id="timer"></span></span></div><h2>Notizen</h2><div id="notes"></div></aside>`
    + `<div id="bar"><i></i></div><script type="application/json" id="notes-data">${notes}</script><script>${script}</script>${notices(themeName)}</body></html>`;
}
