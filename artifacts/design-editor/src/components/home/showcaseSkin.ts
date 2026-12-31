/**
 * Studio skin for the Showcase view of the page electron-link.js serves.
 * Presentation only: ids, data-a commands, sockets and laser maths stay the server's.
 */
export const SHOWCASE_CSS = `<style>
#sc{--c:#00e5ff;--l:rgba(0,229,255,.18);--well:#05070a;display:flex;flex-direction:column;gap:10px;margin:0;padding:12px;border:1px solid var(--l);border-radius:18px;background:radial-gradient(120% 40% at 50% 0,rgba(0,229,255,.08),transparent 70%),#0b0f15}
#sc *{-webkit-tap-highlight-color:transparent}#sc button:focus{outline:none}#sc button:focus-visible{outline:2px solid var(--c);outline-offset:2px}
#sc>b{display:none}#info{display:none}
.sx-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font:700 12px system-ui;letter-spacing:.14em;text-transform:uppercase;color:#e8edf4}
.sx-live{display:flex;align-items:center;gap:6px;font-size:10px;color:#7d8a9c}.sx-live:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.sx-live.on{color:var(--c)}.sx-live.on:before{box-shadow:0 0 8px var(--c)}
.sx-pills{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.sx-pills span{padding:7px 4px;text-align:center;white-space:nowrap;border-radius:999px;background:var(--well);border:1px solid rgba(255,255,255,.06);box-shadow:inset 0 2px 6px #000;font:600 13px system-ui;font-variant-numeric:tabular-nums;color:#cfeff5}
.sx-idle{margin:0;font-size:13px;color:#7d8a9c}
#live{display:flex;flex-direction:column;gap:8px}
#pad{position:relative;align-items:center;margin:0;padding:10px 10px 30px;border-radius:14px;border:1px solid var(--l);background:var(--well);box-shadow:inset 0 8px 22px #000}
#cur{max-height:min(420px,110vw);border-radius:8px}
.sx-hint{position:absolute;left:50%;bottom:7px;transform:translateX(-50%);white-space:nowrap;pointer-events:none;font:500 11px system-ui;color:#657386}
#pad.aim{border-color:var(--c)}#pad.aim .sx-hint{color:var(--c);text-shadow:0 0 8px var(--c)}
#sc .next{margin:0;padding:8px;gap:12px;border:1px solid rgba(255,255,255,.07);border-radius:12px;background:#0e131b}
.sx-thumb{flex:0 0 88px;height:56px;display:flex;align-items:center;justify-content:center;border-radius:8px;background:var(--well)}#sc #nxt{max-width:88px;max-height:56px;border-radius:6px}
.sx-meta small{margin:0;font-size:11px}.sx-meta b{display:block;margin-top:2px;font-size:14px}
#sc .row{gap:8px}
#sc button,#sc .row.alt button,#sc #black{margin:0;min-height:48px;border-radius:12px;border:1px solid var(--l);background:#121924;color:#e8edf4;box-shadow:inset 0 1px 0 rgba(255,255,255,.05);font:600 14px system-ui}
#sc button:active{transform:scale(.98);background:#182433}
#sc .row:not(.alt) button{min-height:56px;font-size:16px;border-color:rgba(0,229,255,.45);background:linear-gradient(#17222f,#101722)}
#sc .row.alt button{background:var(--well);color:var(--c);box-shadow:inset 0 3px 8px #000}
#sc #black{display:flex;align-items:center;justify-content:space-between;padding:0 14px;text-align:left}
#sc #black:after{content:"Off";padding:3px 10px;border-radius:999px;background:var(--well);border:1px solid rgba(255,255,255,.1);font-size:11px;color:#7d8a9c}
#sc #black.on{border-color:var(--c);background:rgba(0,229,255,.12);color:var(--c);box-shadow:inset 0 0 18px rgba(0,229,255,.2)}
#sc #black.on:after{content:"On";background:var(--c);border-color:var(--c);color:#041014}
#sc #go[data-a=start]{background:var(--c);border-color:var(--c);color:#041014}
#sc #go[data-a=end]{order:9;margin-top:6px;background:transparent;color:#aab6c6;border-color:rgba(255,255,255,.14)}
#sc #go.arm[data-a=end]{font-size:0;border-color:#ff5d6c;background:rgba(255,93,108,.12);color:#ff8b95}#sc #go.arm:after{content:"Tap again to end";font-size:14px}
</style>`;

export const SHOWCASE_JS = `<script>(function(){
function q(i){return document.getElementById(i)}
function el(tag,cls,text){var n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n}
var sc=q('sc'),info=q('info'),go=q('go'),black=q('black'),pad=q('pad'),img=q('cur'),next=q('nxt'),box=next.parentNode;
var head=el('div','sx-head','Showcase Controller'),live=el('span','sx-live'),pills=el('div','sx-pills'),idle=el('p','sx-idle');
head.appendChild(live);sc.insertBefore(head,sc.firstChild);sc.insertBefore(pills,go);sc.insertBefore(idle,go);
var a=el('span',''),b=el('span',''),c=el('span','');pills.append(a,b,c);
pad.appendChild(el('span','sx-hint','Drag on the slide to point'));
var thumb=el('span','sx-thumb'),meta=el('div','sx-meta'),label=el('b','');
box.querySelector('small').textContent='Next up';meta.append(box.querySelector('small'),label);thumb.appendChild(next);box.append(thumb,meta);
function sync(){
  var on=go.getAttribute('data-a')==='end',linked=q('state').textContent==='Live',p=info.textContent.split('\u00b7');
  live.textContent=!linked?'Offline':on?'Live':'Ready';live.className='sx-live'+(on&&linked?' on':'');
  pills.hidden=!on;idle.hidden=on;idle.textContent=info.textContent;
  black.setAttribute('aria-pressed',String(black.className==='on'));
  if(!on){disarm();return}
  a.textContent=(p[0]||'').trim();b.textContent=(p[1]||'').trim();c.textContent=(p[2]||'').trim();
  var n=window.st.slideIndex+2,total=window.st.totalSlides;label.textContent=n<=total?'Slide '+n+' of '+total:'End of deck';
}
var armed=0,timer;
function disarm(){armed=0;clearTimeout(timer);go.classList.remove('arm');go.removeAttribute('aria-label')}
go.addEventListener('click',function(e){
  if(go.getAttribute('data-a')!=='end')return;
  if(armed&&Date.now()-armed>350){disarm();return}
  e.stopPropagation();
  if(!armed){armed=Date.now();go.classList.add('arm');go.setAttribute('aria-label','Tap again to end');timer=setTimeout(disarm,3000)}
});
function aim(on){return function(){pad.classList.toggle('aim',on);var d=pad.getAttribute('data-mode')==='draw';pad.lastChild.textContent=d?(on?'Drawing':'Draw on the slide'):on?'Laser on':'Drag on the slide to point'}}
img.addEventListener('pointerdown',aim(true));['pointerup','pointercancel','lostpointercapture'].forEach(function(t){img.addEventListener(t,aim(false))});
var mo=new MutationObserver(sync);[info,q('state')].forEach(function(n){mo.observe(n,{childList:true})});sync();
})()</script>`;
