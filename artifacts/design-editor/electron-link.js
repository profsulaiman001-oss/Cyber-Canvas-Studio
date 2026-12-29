/**
 * Spiexel Link: offline HTTP + WebSocket server on the local network.
 * Messages: { channel: 'link'|'showcase'|'remote', action, payload?, ts }
 * No dependencies (node_modules are not packaged) and no internet.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import os from 'node:os';

const PREFERRED_PORT = 47822;
const HEARTBEAT_MS = 4000;
const DEAD_MS = 13000;
const MAX_MESSAGE = 1024 * 1024;
const MAX_DEVICES = 4;
const MAX_BAD_TOKENS = 20; // per device address, per session
const CHANNELS = ['link', 'showcase', 'remote'];
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const VIRTUAL = /virtual|vmware|vbox|vethernet|hyper-v|docker|wsl|^br-|^veth|^tun|^tap|^utun|zerotier|tailscale|bluetooth/i;

const isPrivate = (ip) => /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

export function lanAddresses() {
  const found = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const e of entries ?? []) {
      if (e.internal || (e.family !== 'IPv4' && e.family !== 4) || !isPrivate(e.address)) continue;
      let score = VIRTUAL.test(name) ? 10 : 0;
      if (e.address.startsWith('169.254.')) score += 5;
      if (!/wi-?fi|wlan|wireless|^wl|^en/i.test(name)) score += 1;
      found.push({ address: e.address, score });
    }
  }
  return found.sort((a, b) => a.score - b.score).map((f) => f.address);
}

const envelope = (channel, action, payload) => ({ channel, action, payload, ts: Date.now() });

function frame(opcode, data) {
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : Buffer.alloc(n < 65536 ? 4 : 10);
  if (n >= 126) {
    head[0] = 0x80 | opcode;
    head[1] = n < 65536 ? 126 : 127;
    if (n < 65536) head.writeUInt16BE(n, 2);
    else head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, data]);
}

export async function createLinkServer({ host, port = PREFERRED_PORT, onDevices, onMessage }) {
  const token = Array.from(randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
  const clients = new Set();
  const bad = new Map();

  const allowed = (req, url) => {
    const ip = req.socket.remoteAddress ?? '';
    if ((bad.get(ip) ?? 0) >= MAX_BAD_TOKENS) return false;
    const given = Buffer.from((url.searchParams.get('token') ?? '').toUpperCase());
    const ok = given.length === token.length && timingSafeEqual(given, Buffer.from(token));
    if (!ok) bad.set(ip, (bad.get(ip) ?? 0) + 1);
    return ok;
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://link.local');
    if (url.pathname !== '/' && url.pathname !== '/check') return void res.writeHead(404).end();
    const ok = allowed(req, url);
    res.writeHead(ok ? 200 : 403, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    });
    if (url.pathname === '/check') return void res.end();
    res.end(ok ? PAGE : '<meta name="viewport" content="width=device-width"><p>This pairing code is not valid. Scan the QR code on your PC again.</p>');
  });

  const write = (client, opcode, data) => {
    if (!client.socket.destroyed) client.socket.write(frame(opcode, data));
  };
  const sendTo = (client, message) => write(client, 1, Buffer.from(JSON.stringify(message)));

  const drop = (client) => {
    if (!clients.delete(client)) return;
    client.socket.destroy();
    onDevices(clients.size);
  };

  const handle = (client, text) => {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || !CHANNELS.includes(m.channel) || typeof m.action !== 'string' || m.action.length > 64) return;
    if (m.channel === 'link' && m.action === 'ping') return sendTo(client, envelope('link', 'pong'));
    if (m.channel === 'link' && m.action === 'pong') return;
    if (m.channel === 'link' && m.action === 'test-ping') sendTo(client, envelope('link', 'test-ack'));
    onMessage({ channel: m.channel, action: m.action, payload: m.payload, ts: Number(m.ts) || Date.now() });
  };

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    const url = new URL(req.url ?? '/', 'http://link.local');
    const key = req.headers['sec-websocket-key'];
    if (url.pathname !== '/ws' || !key || !allowed(req, url) || clients.size >= MAX_DEVICES) {
      return void socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    }
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);

    const client = { socket, seen: Date.now() };
    let buffer = Buffer.alloc(0);
    let parts = [];
    let size = 0;
    const read = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 2 && clients.has(client)) {
        const opcode = buffer[0] & 0x0f;
        let length = buffer[1] & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (buffer.length < 10) return;
          length = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }
        // Browsers always mask; anything else, or oversize, is not our page.
        if (!(buffer[1] & 0x80) || length + size > MAX_MESSAGE) return drop(client);
        if (buffer.length < offset + 4 + length) return;
        const mask = buffer.subarray(offset, offset + 4);
        const data = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
        for (let i = 0; i < data.length; i += 1) data[i] ^= mask[i % 4];
        const fin = buffer[0] & 0x80;
        buffer = buffer.subarray(offset + 4 + length);
        client.seen = Date.now();
        if (opcode === 8) return drop(client);
        if (opcode === 9) write(client, 10, data);
        if (opcode > 2) continue;
        parts.push(data);
        size += data.length;
        if (fin) {
          handle(client, Buffer.concat(parts).toString('utf8'));
          parts = [];
          size = 0;
        }
      }
    };
    clients.add(client);
    socket.setNoDelay(true);
    socket.on('data', read);
    socket.on('end', () => drop(client));
    socket.on('close', () => drop(client));
    onDevices(clients.size);
    if (head.length) read(head);
  });

  const listen = (p) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(p, host, () => { server.off('error', reject); resolve(); });
  });
  try { await listen(port); } catch { await listen(0); }

  const beat = setInterval(() => {
    for (const client of clients) {
      if (Date.now() - client.seen > DEAD_MS) drop(client);
      else sendTo(client, envelope('link', 'ping'));
    }
  }, HEARTBEAT_MS);

  return {
    token,
    port: server.address().port,
    send(message) {
      if (!message || !CHANNELS.includes(message.channel) || typeof message.action !== 'string') return 0;
      for (const client of clients) sendTo(client, { ...message, ts: message.ts || Date.now() });
      return clients.size;
    },
    close() {
      clearInterval(beat);
      for (const client of clients) {
        client.socket.end(frame(8, Buffer.from([0x03, 0xe9]))); // 1001: server going away
        setTimeout(() => client.socket.destroy(), 500).unref();
      }
      clients.clear();
      server.close();
      server.closeAllConnections?.();
    },
  };
}

let session = null;
let generation = 0;

export function stopLink() {
  generation += 1;
  const current = session;
  session = null;
  if (!current) return;
  clearInterval(current.watch);
  current.server.close();
}

async function start(sender, wanted) {
  stopLink();
  const mine = generation;
  const addresses = lanAddresses();
  if (!addresses.length) throw new Error('No local network found. Join Wi-Fi or a phone hotspot, then try again.');
  const address = addresses.includes(wanted) ? wanted : addresses[0];
  const emit = (channel, data) => { if (!sender.isDestroyed() && mine === generation) sender.send(channel, data); };
  const server = await createLinkServer({
    host: address,
    onDevices: (count) => emit('link:status', { count }),
    onMessage: (message) => emit('link:message', message),
  });
  if (mine !== generation) { // stopped or restarted while binding
    server.close();
    return null;
  }
  const watch = setInterval(() => {
    if (lanAddresses().includes(address)) return;
    emit('link:status', { count: 0, error: 'The network changed. Start Spiexel Link again.' });
    stopLink();
  }, HEARTBEAT_MS);
  session = { server, watch };
  return { address, addresses, port: server.port, token: server.token };
}

export function registerLinkHandlers(ipcMain) {
  ipcMain.handle('link:start', (event, address) => start(event.sender, address));
  ipcMain.handle('link:stop', () => stopLink());
  ipcMain.handle('link:send', (_event, message) => session?.server.send(message) ?? 0);
  // A phone can start Showcase, so full screen cannot rely on a click in the page.
  ipcMain.handle('link:fullscreen', async (event, on) => {
    const { BrowserWindow } = await import('electron');
    BrowserWindow.fromWebContents(event.sender)?.setFullScreen(on === true);
  });
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Spiexel Link</title><style>
*{box-sizing:border-box}body{margin:0;background:#0d1117;color:#e6edf3;font:16px system-ui,sans-serif;padding:calc(24px + env(safe-area-inset-top)) 20px calc(24px + env(safe-area-inset-bottom));max-width:440px;margin:auto}
h1{font-size:20px;margin:0 0 20px}.card{border:1px solid rgba(0,245,255,.22);background:#11141a;border-radius:12px;padding:16px;margin-bottom:12px}
#dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:10px;background:#f5b942}
button{width:100%;min-height:52px;border-radius:12px;border:1px solid #00f5ff;background:#00f5ff;color:#061014;font:600 16px system-ui;margin-bottom:12px}
button:disabled{opacity:.4}small{color:#8b949e;display:block;margin-top:6px}[hidden]{display:none!important}
#sc{border-color:rgba(0,229,255,.3)}#sc button{margin:10px 0 0;background:#00e5ff;border-color:#00e5ff;touch-action:manipulation}
#pad{display:flex;justify-content:center;margin-top:10px}#cur{max-width:100%;max-height:45vh;min-height:40px;border:1px solid rgba(0,229,255,.3);touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.next{display:flex;gap:10px;align-items:center;margin-top:8px}#nxt{max-width:96px;max-height:72px}.row{display:flex;gap:8px}
#sc .row.alt button,#sc #black{background:transparent;color:#00e5ff}#sc #black.on{background:#000;box-shadow:0 0 14px rgba(0,229,255,.5)}[hidden]{display:none!important}.tabs,.seg,.dock,.grid{display:flex;gap:6px;margin-bottom:8px}.grid{flex-wrap:wrap}.grid button{flex:1 0 28%}
.tabs button,.seg button,.dock button,.grid button,#chip{background:#11141a;color:#00e5ff;border:1px solid rgba(0,229,255,.3);min-height:44px;margin:0;font-size:13px;touch-action:manipulation}
.tabs button.on,.seg button.on,.grid button.on{background:#00e5ff;color:#061014}
#padbox{position:relative;margin-bottom:8px}#track{height:40vh;border:1px solid rgba(0,229,255,.3);border-radius:12px;touch-action:none;background:#11141a linear-gradient(rgba(0,229,255,.07) 1px,transparent 1px) 0 0/28px 28px;background-image:linear-gradient(rgba(0,229,255,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(0,229,255,.07) 1px,transparent 1px)}
#track.on{border-color:#00e5ff}#chip{position:absolute;right:8px;bottom:8px;width:auto;padding:0 12px}
#dial{width:min(64vw,250px);height:min(64vw,250px);margin:8px auto 12px;border-radius:50%;border:1px solid #00e5ff;position:relative;touch-action:none;display:flex;align-items:center;justify-content:center;user-select:none;-webkit-user-select:none;background:repeating-conic-gradient(rgba(0,229,255,.25) 0 1deg,transparent 1deg 15deg)}
#dial:before{content:"";position:absolute;inset:18px;border-radius:50%;background:#11141a;border:1px solid rgba(0,229,255,.3)}#val{position:relative;font-size:28px;color:#00e5ff}
#knob{position:absolute;inset:0;pointer-events:none}#knob:after{content:"";position:absolute;top:4px;left:calc(50% - 5px);width:10px;height:10px;border-radius:50%;background:#00e5ff}
.dock{position:sticky;bottom:0;background:#0d1117;padding:8px 0 env(safe-area-inset-bottom)}.dock button{flex:1}
#toast{text-align:center;color:#00f5ff;min-height:24px}
</style></head><body><h1>Spiexel Link</h1>
<div class="card" role="status"><span id="dot"></span><b id="state">Reconnecting</b><small id="hint">Connecting to your PC…</small><small id="wake"></small></div>
<button id="ping" disabled>Send Test Ping</button><div id="toast" aria-live="polite"></div>
<div class="tabs"><button id="t-sc" class="on">Showcase</button><button id="t-rm">Remote</button></div>
<div class="card" id="sc"><b>Showcase Controller</b><small id="info">No presentation running</small>
<button id="go" data-a="start">Start Presentation</button>
<div id="live" hidden><div id="pad"><img id="cur" alt="Current slide" draggable="false"></div>
<div class="next"><small>Next</small><img id="nxt" alt="Next slide"></div>
<div class="row"><button data-a="prev">Previous</button><button data-a="next">Next</button></div>
<div class="row alt"><button data-a="zoom-out">Zoom &minus;</button><button data-a="zoom-reset">Fit</button><button data-a="zoom-in">Zoom +</button></div>
<button id="black" data-a="blackout">Blackout Curtain</button></div></div><div id="rm" hidden>
<div class="seg"><button id="m-pad" class="on">Trackpad</button><button id="m-dial">Jog Dial</button></div>
<div id="padbox"><div id="track" aria-label="Canvas trackpad"></div><button id="chip">Pan Canvas</button></div>
<div id="dialbox" hidden><div class="seg" id="targets"></div><div id="dial" aria-label="Jog dial"><i id="knob"></i><b id="val">0</b></div></div>
<div id="ctx"></div>
<div class="dock"><button data-r="undo">Undo</button><button data-r="redo">Redo</button><button data-r="save">Save</button><button data-r="fit">Fit</button></div></div>
<script>
var token=new URLSearchParams(location.search).get('token')||'',ws,delay=500,timer,seen=0,lock,done=false;
function $(i){return document.getElementById(i)}
function show(s,color,hint){$('state').textContent=s;$('dot').style.background=color;$('hint').textContent=hint;$('ping').disabled=s!=='Live'}
function send(a){if(ws&&ws.readyState===1)ws.send(JSON.stringify({channel:'link',action:a,ts:Date.now()}))}
function end(hint){done=true;clearTimeout(timer);show('Disconnected','#ff5d6c',hint)}
function retry(){if(done)return;show('Reconnecting','#f5b942','Keep both devices on the same network.');clearTimeout(timer);timer=setTimeout(connect,delay);delay=Math.min(delay*2,8000)}
function connect(){
  if(done)return;
  var s=ws=new WebSocket('ws://'+location.host+'/ws?token='+encodeURIComponent(token));
  seen=Date.now();
  s.onopen=function(){if(s!==ws)return;delay=500;seen=Date.now();show('Live','#3ddc84','Connected to your PC.');cast('hello');rc('hello')};
  s.onmessage=function(e){if(s!==ws)return;seen=Date.now();var m;try{m=JSON.parse(e.data)}catch(x){return}
    if(m.channel==='showcase')return showcase(m);if(m.channel==='remote'){if(m.action==='state')remote(m.payload||{});return}if(m.channel!=='link')return;if(m.action==='ping')send('pong');
    if(m.action==='test-ack'){$('toast').textContent='Ping received by PC';setTimeout(function(){$('toast').textContent=''},2000)}};
  s.onclose=function(e){if(s!==ws)return;ws=null;
    if(e.code===1001)return end('The PC stopped the server. Scan the new QR code.');
    fetch('/check?token='+encodeURIComponent(token),{cache:'no-store'}).then(function(r){if(r.status===403)end('Pairing code rejected. Scan the QR code again.');else retry()},retry)};
}
setInterval(function(){if(ws&&Date.now()-seen>13000){var s=ws;ws=null;s.close();retry()}},2000);
var st={},thumbs={},deck=0,t0=0,point={x:0,y:0,active:false},queued=false;
function cast(a,p){if(ws&&ws.readyState===1)ws.send(JSON.stringify({channel:'showcase',action:a,payload:p,ts:Date.now()}))}
function src(id,i){var el=$(id),v=thumbs[i];if(!v){el.removeAttribute('src')}else if(el.getAttribute('src')!==v)el.src=v;el.style.visibility=v?'visible':'hidden'}
function clock(){if(!st.isPresenting)return;var s=Math.floor((Date.now()-t0)/1000);$('info').textContent=(st.slideIndex+1)+' / '+st.totalSlides+'  \u00b7  '+Math.floor(s/60)+':'+('0'+s%60).slice(-2)+'  \u00b7  '+Math.round(st.zoom*100)+'%'}
function paint(){var on=!!st.isPresenting;$('live').hidden=!on;$('go').textContent=on?'End Presentation':'Start Presentation';$('go').setAttribute('data-a',on?'end':'start');
  if(!on){$('info').textContent='No presentation running';return}
  src('cur',st.slideIndex);src('nxt',st.slideIndex+1);$('black').className=st.blackout?'on':'';$('black').textContent=st.blackout?'Lift Blackout':'Blackout Curtain';clock()}
function showcase(m){var p=m.payload||{};
  if(m.action==='state'){var began=p.isPresenting&&p.deckId!==deck;if(p.deckId!==deck){deck=p.deckId;thumbs={}}st=p;t0=Date.now()-p.elapsed;paint();if(began)$('sc').scrollIntoView({behavior:'smooth'})}
  else if(m.action==='thumb'&&p.deckId===deck){thumbs[p.index]=p.src;paint()}}
setInterval(clock,1000);
$('sc').addEventListener('click',function(e){var a=e.target.getAttribute('data-a');if(a)cast(a)});
function flush(){queued=false;cast('laser',point)}
function aim(e,active){var r=$('cur').getBoundingClientRect();if(!r.width||!r.height)return;
  point={x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),active:active};
  if(!queued){queued=true;requestAnimationFrame(flush)}}
$('cur').onpointerdown=function(e){e.preventDefault();this.setPointerCapture(e.pointerId);aim(e,true)};
$('cur').onpointermove=function(e){if(point.active)aim(e,true)};
$('cur').onpointerup=$('cur').onpointercancel=function(e){aim(e,false)};
$('ping').onclick=function(){send('test-ping')};
function wake(){
  if(!navigator.wakeLock){$('wake').textContent='This browser cannot keep the screen on over local Wi-Fi. Raise your auto-lock time.';return}
  if(document.visibilityState==='visible'&&(!lock||lock.released))navigator.wakeLock.request('screen').then(function(l){lock=l;$('wake').textContent='Screen will stay on.'},function(){$('wake').textContent='Tap the screen to keep it on.'})
}
document.addEventListener('click',wake);
document.addEventListener('visibilitychange',function(){wake();if(!done&&!document.hidden&&!ws){delay=500;clearTimeout(timer);connect()}});
var rs={selectionType:'none',params:{}},mode='pan',step=1,target='rotation',ctxKey='',pts={},g=null,out={x:0,y:0,z:1},pend=false,dv=0,da=null,dd=0,dp=false;
function rc(a,p){if(ws&&ws.readyState===1)ws.send(JSON.stringify({channel:'remote',action:a,payload:p,ts:Date.now()}))}
function buzz(){if(navigator.vibrate)navigator.vibrate(10)}
function tab(r){$('rm').hidden=!r;$('sc').hidden=r;$('t-rm').className=r?'on':'';$('t-sc').className=r?'':'on';if(r)rc('hello');wake()}
$('t-rm').onclick=function(){tab(true)};$('t-sc').onclick=function(){tab(false)};
function view(d){$('dialbox').hidden=!d;$('padbox').hidden=d;$('m-dial').className=d?'on':'';$('m-pad').className=d?'':'on'}
$('m-pad').onclick=function(){view(false)};$('m-dial').onclick=function(){view(true)};
$('chip').onclick=function(){mode=mode==='pan'?'layer':'pan';this.textContent=mode==='pan'?'Pan Canvas':'Move Layer'};
function btn(label,a,p,on){return '<button data-r="'+a+'"'+(p===undefined?'':' data-p="'+p+'"')+(on?' class="on"':'')+'>'+label+'</button>'}
function row(h){return '<div class="grid">'+h+'</div>'}
function controls(){var t=rs.selectionType,h='';
  if(rs.activeTab==='animate')h=row(btn(rs.isPlaying?'Pause':'Play','togglePlay')+btn('+ Keyframe','addKeyframe')+btn(rs.muted?'Unmute':'Mute','toggleMute'));
  else if(t==='text')h=row(btn('Size &minus;','fontSize',-2)+btn('Size +','fontSize',2)+btn('Bold','bold',undefined,rs.bold))+row(btn('L','align','left',rs.align==='left')+btn('C','align','center',rs.align==='center')+btn('R','align','right',rs.align==='right'));
  else if(t!=='none')h=row(btn('1px','step',1,step===1)+btn('5px','step',5,step===5)+btn('10px','step',10,step===10))+row('<span style="flex:1 0 28%"></span>'+btn('&uarr;','dpad','0,-1')+'<span style="flex:1 0 28%"></span>'+btn('&larr;','dpad','-1,0')+btn('&darr;','dpad','0,1')+btn('&rarr;','dpad','1,0'))+row(btn('Duplicate','duplicate')+btn(rs.locked?'Unlock':'Lock','toggleLock')+btn('Delete','delete')+btn('Layer Up','bringForward')+btn('Layer Down','sendBackward'));
  else h=row(['select','text','shape','brush','eraser','gradient','retouch'].map(function(n){return btn(n.charAt(0).toUpperCase()+n.slice(1),'setTool',n,rs.activeTool===n)}).join(''))+row(btn('Prev Artboard','prevArtboard')+btn('Next Artboard','nextArtboard'));
  if(h!==ctxKey){ctxKey=h;$('ctx').innerHTML=h}}
$('rm').addEventListener('click',function(e){var a=e.target.getAttribute('data-r'),p=e.target.getAttribute('data-p');if(!a)return;buzz();
  if(a==='step'){step=+p;controls()}
  else if(a==='dpad'){var d=p.split(',');rc('nudge',{dx:d[0]*step,dy:d[1]*step})}
  else if(a==='fontSize')rc(a,{delta:+p});
  else if(a==='fit')rc('fitToScreen');
  else if(a==='save')rc('saveProject');
  else rc(a,a==='setTool'?{tool:p}:a==='align'?{value:p}:undefined)});
var T={rotation:['Rotate',1,'°'],opacity:['Opacity',.5,'%'],'3dDepth':['3D Depth',.1,''],blur:['Blur',.3,'%'],timeline:['Timeline',0,'s']};
function shown(){$('val').textContent=(target==='timeline'?dv.toFixed(2):Math.round(dv))+T[target][2]}
function sync(){if(da!==null)return;dv=target==='timeline'?rs.timelineTime||0:(rs.params||{})[target]||0;shown()}
function pills(){$('targets').innerHTML=Object.keys(T).map(function(k){return '<button data-t="'+k+'"'+(k===target?' class="on"':'')+'>'+T[k][0]+'</button>'}).join('')}
$('targets').onclick=function(e){var k=e.target.getAttribute('data-t');if(k){target=k;pills();sync()}};
function angle(e){var r=$('dial').getBoundingClientRect();return Math.atan2(e.clientY-r.top-r.height/2,e.clientX-r.left-r.width/2)*180/Math.PI}
var turn=0;
function dflush(){dp=false;if(dd){rc('adjustParam',{target:target,delta:dd});dd=0}}
$('dial').onpointerdown=function(e){this.setPointerCapture(e.pointerId);da=angle(e)};
$('dial').onpointermove=function(e){if(da===null)return;var a=angle(e),d=((a-da+540)%360)-180;da=a;turn+=d;$('knob').style.transform='rotate('+turn+'deg)';
  var dur=rs.timelineDuration||5,v=d*(target==='timeline'?dur/360:T[target][1]),old=dv,n=dv+v;
  if(target!=='rotation')n=Math.max(0,Math.min(target==='timeline'?dur:target==='3dDepth'?40:100,n));
  dd+=n-old;dv=n;
  var k=target==='rotation'?90:target==='timeline'?1:target==='3dDepth'?5:50;if(Math.floor(old/k)!==Math.floor(n/k))buzz();
  shown();if(!dp){dp=true;requestAnimationFrame(dflush)}};
$('dial').onpointerup=$('dial').onpointercancel=function(){dflush();da=null};
function remote(p){rs=p;controls();sync()}
function list(){return Object.keys(pts).map(function(k){return pts[k]})}
function span(l){return {d:Math.hypot(l[0].x-l[1].x,l[0].y-l[1].y),x:(l[0].x+l[1].x)/2,y:(l[0].y+l[1].y)/2}}
function send_move(){pend=false;var r=$('track').getBoundingClientRect();
  if(out.z!==1)rc('zoom',{scaleFactor:out.z,centerX:out.cx,centerY:out.cy});
  if(out.x||out.y){if(mode==='pan')rc('pan',{dx:out.x*2,dy:out.y*2});else{var z=rs.zoom||1;rc('nudge',{dx:out.x/z,dy:out.y/z})}}
  out={x:0,y:0,z:1}}
var tr=$('track');
tr.onpointerdown=function(e){e.preventDefault();this.setPointerCapture(e.pointerId);if(!g)g={n:0,t:Date.now(),moved:false,pinch:0};
  pts[e.pointerId]={x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY};var l=list();g.n=Math.max(g.n,l.length);if(l.length===2)g.pinch=span(l).d;tr.className='on'};
tr.onpointermove=function(e){var p=pts[e.pointerId];if(!p)return;var dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;
  var l=list();if(Math.hypot(p.x-p.sx,p.y-p.sy)>10)g.moved=true;
  if(l.length===2){var s=span(l),r=tr.getBoundingClientRect();if(!g.zooming&&Math.abs(s.d-g.pinch)>12){g.zooming=g.moved=true;g.pinch=s.d}
    if(g.zooming&&g.pinch>0){out.z*=s.d/g.pinch;out.cx=(s.x-r.left)/r.width;out.cy=(s.y-r.top)/r.height;g.pinch=s.d}}
  else if(l.length===1&&g.n===1&&g.moved){out.x+=dx;out.y+=dy}
  if(!pend){pend=true;requestAnimationFrame(send_move)}};
function lift(e){if(!pts[e.pointerId])return;delete pts[e.pointerId];if(list().length)return;
  if(e.type==='pointerup'&&!g.moved&&Date.now()-g.t<350&&(g.n===2||g.n===3)){rc(g.n===2?'undo':'redo');buzz()}
  g=null;tr.className=''}
tr.onpointerup=tr.onpointercancel=lift;
pills();controls();
wake();connect();
</script></body></html>`;
