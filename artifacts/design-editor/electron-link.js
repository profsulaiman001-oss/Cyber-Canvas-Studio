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
#sc .row.alt button,#sc #black{background:transparent;color:#00e5ff}#sc #black.on{background:#000;box-shadow:0 0 14px rgba(0,229,255,.5)}#toast{text-align:center;color:#00f5ff;min-height:24px}
</style></head><body><h1>Spiexel Link</h1>
<div class="card" role="status"><span id="dot"></span><b id="state">Reconnecting</b><small id="hint">Connecting to your PC…</small><small id="wake"></small></div>
<button id="ping" disabled>Send Test Ping</button><div id="toast" aria-live="polite"></div>
<div class="card" id="sc"><b>Showcase Controller</b><small id="info">No presentation running</small>
<button id="go" data-a="start">Start Presentation</button>
<div id="live" hidden><div id="pad"><img id="cur" alt="Current slide" draggable="false"></div>
<div class="next"><small>Next</small><img id="nxt" alt="Next slide"></div>
<div class="row"><button data-a="prev">Previous</button><button data-a="next">Next</button></div>
<div class="row alt"><button data-a="zoom-out">Zoom &minus;</button><button data-a="zoom-reset">Fit</button><button data-a="zoom-in">Zoom +</button></div>
<button id="black" data-a="blackout">Blackout Curtain</button></div></div><div class="card">Remote<small>Ready for Step 3</small></div>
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
  s.onopen=function(){if(s!==ws)return;delay=500;seen=Date.now();show('Live','#3ddc84','Connected to your PC.');cast('hello')};
  s.onmessage=function(e){if(s!==ws)return;seen=Date.now();var m;try{m=JSON.parse(e.data)}catch(x){return}
    if(m.channel==='showcase')return showcase(m);if(m.channel!=='link')return;if(m.action==='ping')send('pong');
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
wake();connect();
</script></body></html>`;
