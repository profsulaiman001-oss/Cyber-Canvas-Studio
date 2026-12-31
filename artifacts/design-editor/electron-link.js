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
  const report = () => onDevices(clients.size, [...clients].map((c) => ({ id: c.id, name: c.name, ip: c.ip, rttMs: c.rttMs })));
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
    if (client.socket.destroyed) return;
    // A phone 16 MB behind is stalled: drop it so it reconnects with fresh state.
    if (client.socket.writableLength > 16 * 1024 * 1024) return void drop(client);
    client.socket.write(frame(opcode, data));
  };
  const sendTo = (client, message) => {
    // Live state is superseded by the next one, so skip it while the socket is backed up.
    if (message.action === 'selection:state' && client.socket.writableLength > 256 * 1024) return;
    write(client, 1, Buffer.from(JSON.stringify(message)));
  };

  const drop = (client) => {
    if (!clients.delete(client)) return;
    client.socket.destroy();
    report();
  };

  const handle = (client, text) => {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || !CHANNELS.includes(m.channel) || typeof m.action !== 'string' || m.action.length > 64) return;
    if (m.channel === 'link' && m.action === 'ping') return sendTo(client, envelope('link', 'pong'));
    if (m.channel === 'link' && m.action === 'pong') {
      if (client.pinged) { client.rttMs = Date.now() - client.pinged; client.pinged = 0; report(); }
      return;
    }
    if (m.channel === 'link' && m.action === 'hello') {
      client.name = String(m.payload?.deviceName ?? '').trim().slice(0, 32) || 'Phone';
      return report();
    }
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

    const client = { socket, seen: Date.now(), id: randomBytes(4).toString('hex'), ip: (socket.remoteAddress ?? '').replace('::ffff:', ''), name: '', rttMs: null, pinged: 0 };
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
    report();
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
      else { client.pinged = Date.now(); sendTo(client, envelope('link', 'ping')); }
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
  // The Remote cursor is real Chromium input, so hover, clicks and user-gesture APIs behave as with a mouse.
  const { BrowserWindow } = await import('electron');
  let cursor = null;
  const pointer = (action, p = {}) => {
    const win = BrowserWindow.fromWebContents(sender);
    if (!win || win.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    const step = (v) => Math.max(-600, Math.min(600, Number(v) || 0));
    cursor ??= { x: width / 2, y: height / 2 };
    cursor.x = Math.max(0, Math.min(width - 1, cursor.x + step(p.dx)));
    cursor.y = Math.max(0, Math.min(height - 1, cursor.y + step(p.dy)));
    const at = { x: Math.round(cursor.x), y: Math.round(cursor.y) };
    const zoom = sender.getZoomFactor();
    emit('link:message', { channel: 'remote', action: 'cursorAt', payload: { x: at.x / zoom, y: at.y / zoom }, ts: Date.now() });
    if (win.isMinimized()) win.restore();
    if (!win.isFocused()) win.focus();
    sender.focus();
    sender.sendInputEvent({ type: 'mouseMove', ...at });
    if (action !== 'click') return;
    const clickCount = Math.max(1, Math.min(3, Number(p.count) || 1));
    sender.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount, ...at });
    sender.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount, ...at });
  };
  const server = await createLinkServer({
    host: address,
    onDevices: (count, devices) => emit('link:status', { count, devices }),
    onMessage: (message) => {
      if (message.channel === 'remote' && (message.action === 'cursor' || message.action === 'click')) {
        if (!sender.isDestroyed() && mine === generation) pointer(message.action, message.payload ?? {});
      } else emit('link:message', message);
    },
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
html{color-scheme:dark}#rm{--l:rgba(0,245,255,.14);--c:#00f5ff;font-size:13px}
#rm button{width:auto;min-width:0;min-height:44px;margin:0;padding:4px 2px;border:1px solid var(--l);border-radius:10px;background:#0f141c;color:#c9d4e3;font:600 12px system-ui;touch-action:manipulation}
#rm button.on{color:var(--c);border-color:var(--c);box-shadow:inset 0 0 14px rgba(0,245,255,.14)}#rm button:active{background:#16222c}
#rm .deck{background:radial-gradient(120% 80% at 50% 0,rgba(0,245,255,.09),transparent 60%),#0a0d12;border:1px solid var(--l);border-radius:18px;padding:10px;margin-bottom:10px}
#rm .seg{display:flex;margin-bottom:10px;border-bottom:1px solid rgba(255,255,255,.07)}
#rm .seg button{flex:1;min-height:40px;border:0;border-bottom:2px solid transparent;border-radius:0;background:none;box-shadow:none;color:#8b98ab}
#rm .seg button.on{color:var(--c);border-bottom-color:var(--c)}#rm .seg button:after{content:"";display:block;width:4px;height:4px;border-radius:2px;margin:3px auto 0}#rm .seg button.on:after{background:var(--c);box-shadow:0 0 6px var(--c)}
#track{height:34vh;min-height:190px;border:1px solid var(--l);border-radius:12px;touch-action:none;background-color:#05070a;background-image:radial-gradient(rgba(0,245,255,.2) 1px,transparent 1px);background-size:22px 22px;box-shadow:inset 0 6px 18px #000}#track.on{border-color:var(--c)}
.bar,.grid4{display:grid;gap:6px}.bar{grid-template-columns:repeat(5,1fr);margin-top:8px}.grid4{grid-template-columns:repeat(4,1fr)}
#ctx .grid{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}#ctx .grid>*{flex:1 0 28%}
#dial{display:block;width:min(62vw,240px);margin:6px auto;touch-action:none;user-select:none;-webkit-user-select:none}#val{fill:#00f5ff;font:600 26px system-ui;font-variant-numeric:tabular-nums}
#toast{text-align:center;color:#00f5ff;min-height:24px}
#pad{position:relative;align-items:center}#ink{position:absolute;pointer-events:none}
#tools2{display:flex;flex-wrap:wrap;gap:6px;align-items:center}#sc #tools2 button{flex:1;width:auto;margin:0;min-height:44px;background:#121924;color:#00e5ff;border:1px solid rgba(0,229,255,.3)}#sc #tools2 button.on{background:#00e5ff;color:#061014}
#sw{display:flex;gap:14px;justify-content:center;width:100%}#sw i{width:28px;height:28px;border-radius:50%;border:2px solid transparent}#sw i.on{border-color:#fff;box-shadow:0 0 8px #00e5ff}
#notes{margin:8px 0 0;padding:12px;border:1px solid rgba(0,229,255,.18);border-radius:12px;background:#0e131b;color:#e8edf4;font-size:16px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;max-height:30vh;overflow:auto}
#cd{min-height:44px;border-radius:12px;background:#05070a;color:#e8edf4;border:1px solid rgba(0,229,255,.18);padding:0 10px}
#info,.sx-pills span:first-child{cursor:pointer}.sx-pills span:first-child:after{content:" ▾"}#sc.low #info,#sc.low .sx-pills span:nth-child(2){color:#ffb454;border-color:#ffb454}
#jump{position:fixed;inset:0;z-index:50;display:flex;align-items:flex-end;background:rgba(0,0,0,.65)}#grid{width:100%;max-height:65vh;overflow:auto;display:grid;grid-template-columns:repeat(3,1fr);align-content:start;gap:8px;padding:14px 14px calc(14px + env(safe-area-inset-bottom));background:#0b0f15;border-top:1px solid #00e5ff;border-radius:18px 18px 0 0}
#grid div{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:70px;padding:4px;border:1px solid rgba(255,255,255,.1);border-radius:10px;font-size:12px}#grid div.on{border-color:#00e5ff;color:#00e5ff}#grid img{max-width:100%;max-height:80px}
</style></head><body><h1>Spiexel Link</h1>
<div class="card" role="status"><span id="dot"></span><b id="state">Reconnecting</b><small id="hint">Connecting to your PC…</small><small id="wake"></small></div>
<button id="ping" disabled>Send Test Ping</button><div id="toast" aria-live="polite"></div>
<div class="card" id="prefs"><label><input id="hap" type="checkbox"> Haptics</label><input id="dname" maxlength="32" aria-label="Device name" style="display:block;width:100%;margin-top:10px;min-height:44px;border-radius:10px;padding:0 10px;background:#05070a;color:#e6edf3;border:1px solid rgba(0,245,255,.3);font-size:16px"></div>
<div class="tabs"><button id="t-sc" class="on">Showcase</button><button id="t-rm">Remote</button></div>
<div class="card" id="sc"><b>Showcase Controller</b><small id="info">No presentation running</small>
<button id="go" data-a="start">Start Presentation</button>
<div id="live" hidden><div id="tools2"><button id="md-l" class="on">Laser</button><button id="md-d">Draw</button><button id="md-c">Clear</button><div id="sw" hidden></div></div><div id="pad"><img id="cur" alt="Current slide" draggable="false"><canvas id="ink"></canvas></div>
<div id="notes" hidden></div>
<div class="next"><small>Next</small><img id="nxt" alt="Next slide"></div>
<div class="row"><button data-a="prev">Previous</button><button data-a="next">Next</button></div>
<div class="row alt"><button data-a="zoom-out">Zoom &minus;</button><button data-a="zoom-reset">Fit</button><button data-a="zoom-in">Zoom +</button></div>
<button id="black" data-a="blackout">Blackout Curtain</button><select id="cd" aria-label="Countdown"><option value="0">Countdown off</option><option value="3">3 min</option><option value="5">5 min</option><option value="10">10 min</option><option value="15">15 min</option><option value="20">20 min</option><option value="30">30 min</option><option value="45">45 min</option><option value="60">60 min</option></select></div></div><div id="jump" hidden><div id="grid"></div></div><div id="rm" hidden><div class="deck">
<div class="seg"><button id="m-pad" class="on">Trackpad</button><button id="m-dial">Jog Dial</button></div>
<div id="padbox"><div id="track" aria-label="Canvas trackpad"></div><div class="bar"><button id="m-cur" class="on">Cursor</button><button id="m-move">Move</button><button data-r="deselect">Esc</button><button data-r="prevLayer">Prev<br>Layer</button><button data-r="nextLayer">Next<br>Layer</button></div></div>
<div id="dialbox" hidden><div class="grid4" id="targets"></div><svg id="dial" viewBox="0 0 200 200" aria-label="Jog dial"><circle cx="100" cy="100" r="94" fill="#05070a" stroke="rgba(0,245,255,.3)"/><g stroke="rgba(0,245,255,.55)"><path d="M100 14v10" transform="rotate(0 100 100)"/><path d="M100 14v5" transform="rotate(10 100 100)"/><path d="M100 14v5" transform="rotate(20 100 100)"/><path d="M100 14v5" transform="rotate(30 100 100)"/><path d="M100 14v5" transform="rotate(40 100 100)"/><path d="M100 14v5" transform="rotate(50 100 100)"/><path d="M100 14v10" transform="rotate(60 100 100)"/><path d="M100 14v5" transform="rotate(70 100 100)"/><path d="M100 14v5" transform="rotate(80 100 100)"/><path d="M100 14v5" transform="rotate(90 100 100)"/><path d="M100 14v5" transform="rotate(100 100 100)"/><path d="M100 14v5" transform="rotate(110 100 100)"/><path d="M100 14v10" transform="rotate(120 100 100)"/><path d="M100 14v5" transform="rotate(130 100 100)"/><path d="M100 14v5" transform="rotate(140 100 100)"/><path d="M100 14v5" transform="rotate(150 100 100)"/><path d="M100 14v5" transform="rotate(160 100 100)"/><path d="M100 14v5" transform="rotate(170 100 100)"/><path d="M100 14v10" transform="rotate(180 100 100)"/><path d="M100 14v5" transform="rotate(190 100 100)"/><path d="M100 14v5" transform="rotate(200 100 100)"/><path d="M100 14v5" transform="rotate(210 100 100)"/><path d="M100 14v5" transform="rotate(220 100 100)"/><path d="M100 14v5" transform="rotate(230 100 100)"/><path d="M100 14v10" transform="rotate(240 100 100)"/><path d="M100 14v5" transform="rotate(250 100 100)"/><path d="M100 14v5" transform="rotate(260 100 100)"/><path d="M100 14v5" transform="rotate(270 100 100)"/><path d="M100 14v5" transform="rotate(280 100 100)"/><path d="M100 14v5" transform="rotate(290 100 100)"/><path d="M100 14v10" transform="rotate(300 100 100)"/><path d="M100 14v5" transform="rotate(310 100 100)"/><path d="M100 14v5" transform="rotate(320 100 100)"/><path d="M100 14v5" transform="rotate(330 100 100)"/><path d="M100 14v5" transform="rotate(340 100 100)"/><path d="M100 14v5" transform="rotate(350 100 100)"/></g><g id="knob" stroke="#00f5ff" stroke-width="2" fill="#00f5ff"><path d="M100 100V34"/><circle cx="100" cy="30" r="6"/></g><circle cx="100" cy="100" r="44" fill="#0f141c" stroke="rgba(0,245,255,.2)"/><text id="val" x="100" y="109" text-anchor="middle">0</text></svg></div></div>
<div id="info2" style="color:#8b98ab;font-size:12px;margin:0 2px 6px"></div><div id="ctx"></div><input id="asset" type="file" accept="image/*" hidden>
<div class="deck"><div class="seg" id="cats"><button data-c="tools" class="on">Tools</button><button data-c="panels">Panels</button><button data-c="work">Workspace</button></div>
<div class="grid4" id="tools"><button data-r="setTool" data-p="select">Select</button><button data-r="setTool" data-p="pan">Pan</button><button data-r="setTool" data-p="zoom">Zoom</button><button data-r="setTool" data-p="text">Text</button><button data-r="setTool" data-p="shape">Shape</button><button data-r="setTool" data-p="brush">Brush</button><button data-r="setTool" data-p="eraser">Eraser</button><button data-r="setTool" data-p="gradient">Gradient</button><button data-r="setTool" data-p="retouch">Retouch</button><button data-r="setTool" data-p="crop">Crop</button><button data-r="setTool" data-p="eyedropper">Eyedropper</button></div><div class="grid4" id="panels" hidden><button data-r="openPanel" data-p="layers">Layers</button><button data-r="openPanel" data-p="threeD">3D Extrusion</button><button data-r="openPanel" data-p="shadows">Shadows</button><button data-r="openPanel" data-p="effects">Effects</button><button data-r="openPanel" data-p="brushStudio">Brush Studio</button><button data-r="openPanel" data-p="animate">Animate</button></div><div class="grid4" id="work" hidden><button data-r="prevArtboard">Prev Page</button><button data-r="nextArtboard">Next Page</button><button data-r="toggleTimeline">Timeline</button><button data-r="undo">Undo</button><button data-r="redo">Redo</button><button data-r="save">Save</button><button data-r="fit">Fit</button><button id="m-pan" data-r="trackPan">Pan</button></div></div></div>
<script>
var token=new URLSearchParams(location.search).get('token')||'',ws,delay=500,timer,seen=0,lock,done=false;
function $(i){return document.getElementById(i)}
function show(s,color,hint){$('state').textContent=s;$('dot').style.background=color;$('hint').textContent=hint;$('ping').disabled=s!=='Live'}
function send(a){if(ws&&ws.readyState===1)ws.send(JSON.stringify({channel:'link',action:a,ts:Date.now()}))}
function end(hint){done=true;clearTimeout(timer);show('Disconnected','#ff5d6c',hint)}
var linked=false,down=false;
function retry(){if(done)return;if(linked&&!down){down=true;note(false,'Connection lost, reconnecting')}show('Reconnecting','#f5b942','Keep both devices on the same network.');clearTimeout(timer);timer=setTimeout(connect,delay);delay=Math.min(delay*2,8000)}
function connect(){
  if(done)return;
  var s=ws=new WebSocket('ws://'+location.host+'/ws?token='+encodeURIComponent(token));
  seen=Date.now();
  s.onopen=function(){if(s!==ws)return;delay=500;seen=Date.now();show('Live','#3ddc84','Connected to your PC.');hello();note(true,linked?'Reconnected to PC':'Connected to PC');linked=true;down=false;cast('hello');rc('hello')};
  s.onmessage=function(e){if(s!==ws)return;seen=Date.now();var m;try{m=JSON.parse(e.data)}catch(x){return}
    if(m.channel==='showcase')return showcase(m);if(m.channel==='remote'){if(m.action==='selection:state')remote(m.payload||{});else if(m.action==='ack'){var q=m.payload||{};if(q.kind){buzz();note(q.ok,q.message)}else ack(q)}return}if(m.channel!=='link')return;if(m.action==='ping')send('pong');
    if(m.action==='test-ack'){$('toast').textContent='Ping received by PC';setTimeout(function(){$('toast').textContent=''},2000)}};
  s.onclose=function(e){if(s!==ws)return;ws=null;
    if(e.code===1001)return end('The PC stopped the server. Scan the new QR code.');
    fetch('/check?token='+encodeURIComponent(token),{cache:'no-store'}).then(function(r){if(r.status===403)end('Pairing code rejected. Scan the QR code again.');else retry()},retry)};
}
setInterval(function(){if(ws&&Date.now()-seen>13000){var s=ws;ws=null;s.close();retry()}},2000);
var st={},thumbs={},deck=0,t0=0,point={x:0,y:0,active:false},queued=false;
function cast(a,p){if(ws&&ws.readyState===1)ws.send(JSON.stringify({channel:'showcase',action:a,payload:p,ts:Date.now()}))}
function src(id,i){var el=$(id),v=thumbs[i];if(!v){el.removeAttribute('src')}else if(el.getAttribute('src')!==v)el.src=v;el.style.visibility=v?'visible':'hidden'}
function clock(){if(!st.isPresenting)return;var s=Math.floor((Date.now()-t0)/1000);$('info').textContent=(st.slideIndex+1)+' / '+st.totalSlides+'  \u00b7  '+timeText(s)+'  \u00b7  '+Math.round(st.zoom*100)+'%'}
function paint(){var on=!!st.isPresenting;$('live').hidden=!on;$('go').textContent=on?'End Presentation':'Start Presentation';$('go').setAttribute('data-a',on?'end':'start');
  if(!on){$('info').textContent='No presentation running';$('jump').hidden=true;$('sc').classList.remove('low');return}
  src('cur',st.slideIndex);src('nxt',st.slideIndex+1);$('black').className=st.blackout?'on':'';$('black').textContent=st.blackout?'Lift Blackout':'Blackout Curtain';var t=notes[st.slideIndex]||'';$('notes').textContent=t;$('notes').hidden=!t;clock();redraw()}
function showcase(m){var p=m.payload||{};
  if(m.action==='state'){var began=p.isPresenting&&p.deckId!==deck;if(st.isPresenting&&p.isPresenting&&p.slideIndex!==st.slideIndex)buzz();if(p.deckId!==deck){deck=p.deckId;thumbs={};notes={};strokes={};warned=false;$('jump').hidden=true}st=p;t0=Date.now()-p.elapsed;paint();if(began)$('sc').scrollIntoView({behavior:'smooth'})}
  else if(m.action==='thumb'&&p.deckId===deck){thumbs[p.index]=p.src;notes[p.index]=p.note;paint();if(!$('jump').hidden)grid()}}
setInterval(clock,1000);
$('sc').addEventListener('click',function(e){var a=e.target.getAttribute('data-a');if(a)cast(a)});
function flush(){queued=false;cast('laser',point)}
function aim(e,active){var r=$('cur').getBoundingClientRect();if(!r.width||!r.height)return;
  point={x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),active:active};
  if(!queued){queued=true;requestAnimationFrame(flush)}}
$('cur').onpointerdown=function(e){e.preventDefault();this.setPointerCapture(e.pointerId);if(drawing)begin(e);else aim(e,true)};
$('cur').onpointermove=function(e){if(pen)extend(e);else if(point.active)aim(e,true)};
$('cur').onpointerup=$('cur').onpointercancel=$('cur').onlostpointercapture=function(e){if(pen){ship();pen=null}else if(point.active)aim(e,false)};
var drawing=false,pen=null,batch=null,color='#00e5ff',strokes={},notes={},warned=false,limit=0;
function at(e){var i=$('cur'),r=i.getBoundingClientRect();function c(n){return Math.round(Math.max(0,Math.min(1,n))*10000)/10000}return [c((e.clientX-r.left-i.clientLeft)/i.clientWidth),c((e.clientY-r.top-i.clientTop)/i.clientHeight)]}
function begin(e){if(pen)return;var p=at(e);pen={color:color,width:.006,points:p.concat(p)};(strokes[st.slideIndex]=strokes[st.slideIndex]||[]).push(pen);queue(st.slideIndex,p.concat(p));redraw()}
function extend(e){var p=at(e),last=pen.points.slice(-2);pen.points.push(p[0],p[1]);queue(batch?batch.i:st.slideIndex,last.concat(p));redraw()}
function queue(i,pts){if(batch){batch.points.push(pts[2],pts[3]);return}batch={i:i,color:pen.color,width:pen.width,points:pts};requestAnimationFrame(ship)}
function ship(){if(batch){cast('ink',batch);batch=null}}
function redraw(){var i=$('cur'),c=$('ink'),w=i.clientWidth,h=i.clientHeight,k=window.devicePixelRatio||1;c.style.left=i.offsetLeft+i.clientLeft+'px';c.style.top=i.offsetTop+i.clientTop+'px';c.style.width=w+'px';c.style.height=h+'px';c.width=w*k;c.height=h*k;var g=c.getContext('2d');g.lineCap=g.lineJoin='round';
  (strokes[st.slideIndex]||[]).forEach(function(s){g.strokeStyle=s.color;g.lineWidth=s.width*c.width;g.beginPath();g.moveTo(s.points[0]*c.width,s.points[1]*c.height);for(var n=2;n<s.points.length;n+=2)g.lineTo(s.points[n]*c.width,s.points[n+1]*c.height);g.stroke()})}
$('cur').onload=redraw;window.addEventListener('resize',redraw);
function setDraw(d){drawing=d;$('md-d').className=d?'on':'';$('md-l').className=d?'':'on';$('sw').hidden=!d;$('pad').setAttribute('data-mode',d?'draw':'laser');redraw();buzz()}
$('md-l').onclick=function(){setDraw(false)};$('md-d').onclick=function(){setDraw(true)};
$('md-c').onclick=function(){batch=null;pen=null;delete strokes[st.slideIndex];cast('ink-clear',{i:st.slideIndex});redraw();buzz()};
['#00e5ff','#ffd84d','#ff5d6c','#ffffff'].forEach(function(v,n){var d=document.createElement('i');d.style.background=v;d.className=n?'':'on';d.onclick=function(){color=v;[].forEach.call($('sw').children,function(x){x.className=x===d?'on':''})};$('sw').appendChild(d)});
function timeText(s){var v=limit?limit-s:s,a=Math.abs(v),low=limit>0&&v<=60;$('sc').classList.toggle('low',low);
  if(low&&v>0&&!warned){warned=true;buzz();setTimeout(buzz,180);setTimeout(buzz,360)}
  return (limit?(v<0?'+':'-'):'')+Math.floor(a/60)+':'+('0'+a%60).slice(-2)}
$('cd').onchange=function(){limit=this.value*60;warned=false;clock()};
function grid(){var g=$('grid');g.textContent='';for(var n=0;n<st.totalSlides;n++){var d=document.createElement('div');d.setAttribute('data-i',n);d.className=n===st.slideIndex?'on':'';if(thumbs[n]){var m=new Image();m.src=thumbs[n];m.alt='';d.appendChild(m)}d.appendChild(document.createTextNode(n+1));g.appendChild(d)}}
$('sc').addEventListener('click',function(e){if(st.isPresenting&&(e.target===$('info')||e.target.matches('.sx-pills span:first-child'))){grid();$('jump').hidden=false}});
$('jump').onclick=function(e){var d=e.target.closest('[data-i]');if(d){cast('goto',{index:+d.getAttribute('data-i')});buzz()}if(d||e.target===this)this.hidden=true};
$('ping').onclick=function(){send('test-ping')};
function wake(){
  if(!navigator.wakeLock){$('wake').textContent='This browser cannot keep the screen on over local Wi-Fi. Raise your auto-lock time.';return}
  if(document.visibilityState==='visible'&&(!lock||lock.released))navigator.wakeLock.request('screen').then(function(l){lock=l;$('wake').textContent='Screen will stay on.'},function(){$('wake').textContent='Tap the screen to keep it on.'})
}
document.addEventListener('click',wake);
document.addEventListener('visibilitychange',function(){wake();if(!done&&!document.hidden&&!ws){delay=500;clearTimeout(timer);connect()}});
var rs={selectionType:'none',params:{}},mode='cursor',step=1,target='rotation',ctxKey='',pts={},g=null,out={x:0,y:0},pend=false,dv=0,da=null,dd=0,dp=false;
function rc(a,p){if(ws&&ws.readyState===1)ws.send(JSON.stringify({channel:'remote',action:a,payload:p,ts:Date.now()}))}
var host=null;try{host=window.parent!==window&&window.parent.__spxHost||null}catch(x){}
function get(k){try{return localStorage.getItem(k)}catch(x){return null}}
function put(k,v){try{localStorage.setItem(k,v)}catch(x){}}
function guess(){var m=navigator.userAgent.match(/Android [^;)]*; ([^;)]+)/),n=m?m[1].split(' Build')[0]:'';return n.length>1?n:/iPhone|iPad/.test(navigator.userAgent)?'iPhone':'Android phone'}
function hello(){if(ws&&ws.readyState===1)ws.send(JSON.stringify({channel:'link',action:'hello',payload:{deviceName:(host?host.deviceName():get('spx-device'))||guess()},ts:Date.now()}))}
function buzz(){if(host)host.haptic();else if(get('spx-haptics')!=='0'&&navigator.vibrate)navigator.vibrate(10)}
$('prefs').hidden=!!host;$('hap').checked=get('spx-haptics')!=='0';$('dname').value=get('spx-device')||guess();
$('hap').onchange=function(){put('spx-haptics',this.checked?'1':'0');buzz()};$('dname').onchange=function(){put('spx-device',this.value.trim());hello()};
function note(ok,msg){if(host)host.toast(msg);else ack({ok:ok,message:msg})}
function tab(r){if(r)setMode('cursor');$('rm').hidden=!r;$('sc').hidden=r;$('t-rm').className=r?'on':'';$('t-sc').className=r?'':'on';if(r)rc('hello');wake()}
$('t-rm').onclick=function(){tab(true)};$('t-sc').onclick=function(){tab(false)};
function view(d){$('dialbox').hidden=!d;$('padbox').hidden=d;$('m-dial').className=d?'on':'';$('m-pad').className=d?'':'on'}
$('m-pad').onclick=function(){view(false)};$('m-dial').onclick=function(){view(true)};
function btn(label,a,p,on){return '<button data-r="'+a+'"'+(p===undefined?'':' data-p="'+p+'"')+(on?' class="on"':'')+'>'+label+'</button>'}
function row(h){return '<div class="grid">'+h+'</div>'}
function marks(){[].forEach.call(document.querySelectorAll('#tools button,#panels button'),function(b){var p=b.getAttribute('data-p');b.className=(b.getAttribute('data-r')==='setTool'?rs.activeTool===p:p==='brushStudio'?rs.activeTool==='brush':rs.activeTab===p)?'on':''})}
function controls(){marks();var t=rs.selectionType,h='',q=rs.params||{};
  var nudge=row(btn('1px','step',1,step===1)+btn('5px','step',5,step===5)+btn('10px','step',10,step===10))+row(btn('&larr;','dpad','-1,0')+btn('&uarr;','dpad','0,-1')+btn('&darr;','dpad','0,1')+btn('&rarr;','dpad','1,0'));
  var acts=row(btn('Duplicate','duplicate')+btn(rs.locked?'Unlock':'Lock','toggleLock')+btn('Delete','delete')+btn('Layer Up','bringForward')+btn('Layer Down','sendBackward'));
  var fade=btn('Opacity &minus;','opacity',-10)+btn('Opacity +','opacity',10);
  if(rs.activeTab==='animate')h=row(btn(rs.isPlaying?'Pause':'Play','togglePlay')+btn('+ Keyframe','addKeyframe')+btn(rs.muted?'Unmute':'Mute','toggleMute'));
  else if(t==='text')h=row(btn('Size &minus;','fontSize',-2)+btn('Size +','fontSize',2)+btn('Bold','bold',undefined,rs.bold))+row(btn('L','align','left',rs.align==='left')+btn('C','align','center',rs.align==='center')+btn('R','align','right',rs.align==='right'))+row(btn('Typography','openPanel','typography'));
  else if(t==='image')h=row(fade+btn('Blur &minus;','blur',-5)+btn('Blur +','blur',5)+btn('Adjust','openPanel','adjust')+btn('Replace','replace'))+nudge+acts;
  else if(t==='shape')h=row(btn('Fill','openPanel','fill')+btn('Stroke','openPanel','stroke')+btn('Radius','openPanel','properties')+btn('3D Depth','openPanel','threeD'))+nudge+acts;
  else if(t==='group')h=row(fade)+nudge+acts;
  else h=row(btn('Text','setTool','text')+btn('Shape','setTool','shape')+btn('Undo','undo'));
  $('info2').textContent=t==='none'?'Nothing selected':t==='text'?'Text, '+rs.fontSize+' px, '+(rs.params||{}).opacity+'%':t.charAt(0).toUpperCase()+t.slice(1)+', opacity '+q.opacity+'%'+(t==='image'?', blur '+q.blur+'%':t==='shape'?', radius '+rs.cornerRadius:'');
  if(h!==ctxKey){ctxKey=h;$('ctx').innerHTML=h}}
function setMode(m){if(mode==='layer'&&m!=='layer'){if(out.x||out.y)send_move();rc('release')}mode=m;out={x:0,y:0};$('m-cur').className=m==='cursor'?'on':'';$('m-move').className=m==='layer'?'on':'';$('m-pan').className=m==='pan'?'on':''}
$('m-cur').onclick=function(){setMode('cursor')};$('m-move').onclick=function(){setMode('layer')};
var ackT;function ack(p){var e=$('ack');if(!e){e=document.createElement('div');e.id='ack';e.setAttribute('aria-live','polite');e.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));padding:8px 14px;border-radius:99px;background:#0f141c;border:1px solid;font-size:13px;white-space:nowrap;pointer-events:none;z-index:99';document.body.appendChild(e)}e.textContent=p.message||'';e.style.color=p.ok?'#00f5ff':'#f5b942';e.hidden=false;clearTimeout(ackT);ackT=setTimeout(function(){e.hidden=true},1800)}
$('cats').onclick=function(e){var k=e.target.getAttribute('data-c');if(!k)return;['tools','panels','work'].forEach(function(n){$(n).hidden=n!==k});[].forEach.call(this.children,function(b){b.className=b.getAttribute('data-c')===k?'on':''})};
$('rm').addEventListener('click',function(e){var t=e.target.closest('[data-r]');if(!t)return;var a=t.getAttribute('data-r'),p=t.getAttribute('data-p');if(!a)return;buzz();
  if(a==='replace'){$('asset').click();return}
  if(a==='trackPan'){setMode('pan');view(false)}
  else if(a==='step'){step=+p;controls()}
  else if(a==='dpad'){var d=p.split(',');rc('nudge',{dx:d[0]*step,dy:d[1]*step})}
  else if(a==='fontSize')rc(a,{delta:+p});
  else if(a==='opacity'||a==='blur')rc('adjustParam',{target:a,delta:+p});
  else if(a==='fit')rc('fitToScreen');
  else if(a==='save')rc('saveProject');
  else rc(a,a==='setTool'?{tool:p}:a==='openPanel'?{panel:p}:a==='align'?{value:p}:undefined)});
var T={rotation:['Rotate',1,'°'],opacity:['Opacity',.5,'%'],'3dDepth':['3D Depth',.1,''],blur:['Blur',.3,'%'],timeline:['Timeline',0,'s']};
function shown(){$('val').textContent=(target==='timeline'?dv.toFixed(2):Math.round(dv))+T[target][2]}
function sync(){if(da!==null)return;dv=target==='timeline'?rs.timelineTime||0:(rs.params||{})[target]||0;shown()}
function pills(){$('targets').innerHTML=Object.keys(T).map(function(k){return '<button data-t="'+k+'"'+(k===target?' class="on"':'')+'>'+T[k][0]+'</button>'}).join('')}
$('targets').onclick=function(e){var k=e.target.getAttribute('data-t');if(k){target=k;pills();sync()}};
function angle(e){var r=$('dial').getBoundingClientRect();return Math.atan2(e.clientY-r.top-r.height/2,e.clientX-r.left-r.width/2)*180/Math.PI}
var turn=0;
function dflush(){dp=false;if(dd){rc('adjustParam',{target:target,delta:dd});dd=0}}
$('dial').onpointerdown=function(e){this.setPointerCapture(e.pointerId);da=angle(e)};
$('dial').onpointermove=function(e){if(da===null)return;var a=angle(e),d=((a-da+540)%360)-180;da=a;turn+=d;$('knob').setAttribute('transform','rotate('+turn+' 100 100)');
  var dur=rs.timelineDuration||5,v=d*(target==='timeline'?dur/360:T[target][1]),old=dv,n=dv+v;
  if(target!=='rotation')n=Math.max(0,Math.min(target==='timeline'?dur:target==='3dDepth'?40:100,n));
  dd+=n-old;dv=n;
  var k=target==='rotation'?90:target==='timeline'?1:target==='3dDepth'?5:50;if(Math.floor(old/k)!==Math.floor(n/k))buzz();
  shown();if(!dp){dp=true;requestAnimationFrame(dflush)}};
$('dial').onpointerup=$('dial').onpointercancel=function(){dflush();da=null};
function remote(p){var changed=p.selectionKey!==rs.selectionKey;rs=p;if(changed){buzz();if(p.selectionType==='none')setMode('cursor')}controls();sync()}
$('asset').onchange=function(){var f=this.files[0];this.value='';if(!f)return;var img=new Image(),u=URL.createObjectURL(f);
  img.onload=function(){URL.revokeObjectURL(u);var max=1600,d='';do{var k=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));c.getContext('2d').drawImage(img,0,0,c.width,c.height);d=c.toDataURL('image/webp',.85);max=Math.round(max*.75)}while(d.length>900000&&max>200);rc('replaceAsset',{src:d})};
  img.onerror=function(){URL.revokeObjectURL(u);note(false,'Could not read that image')};img.src=u};
function span(a,b){return {d:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2}}
function send_move(){pend=false;if(out.x||out.y){if(mode==='cursor'){var k=1.4+Math.min(2,Math.hypot(out.x,out.y)/14);rc('cursor',{dx:out.x*k,dy:out.y*k})}else if(mode==='pan')rc('pan',{dx:out.x*2,dy:out.y*2});else{var z=rs.zoom||1;rc('nudge',{dx:out.x/z,dy:out.y/z})}}out={x:0,y:0}}
var tr=$('track'),prev=0,tapAt=0,taps=0;
tr.addEventListener('touchstart',function(e){e.preventDefault();var l=e.targetTouches;if(!g)g={n:0,t:Date.now(),moved:false,at:{}};g.n=Math.max(g.n,l.length);
  [].forEach.call(e.changedTouches,function(t){g.at[t.identifier]={x:t.clientX,y:t.clientY,sx:t.clientX,sy:t.clientY}});prev=0;if(l.length>1)out={x:0,y:0};tr.className='on'},{passive:false});
tr.addEventListener('touchmove',function(e){e.preventDefault();if(!g)return;var l=e.targetTouches,dx=0,dy=0;
  [].forEach.call(e.changedTouches,function(t){var p=g.at[t.identifier];if(!p)return;dx=t.clientX-p.x;dy=t.clientY-p.y;p.x=t.clientX;p.y=t.clientY;if(Math.hypot(p.x-p.sx,p.y-p.sy)>10)g.moved=true});
  if(l.length!==2)prev=0;
  if(l.length===2){var s=span(l[0],l[1]),r=tr.getBoundingClientRect();if(!prev){prev=s.d;return}var f=s.d/prev;if(Math.abs(f-1)<.006)return;prev=s.d;g.moved=true;
    rc('zoom',{scaleFactor:Math.max(.85,Math.min(1.18,f)),centerX:(s.x-r.left)/r.width,centerY:(s.y-r.top)/r.height})}
  else if(l.length===1&&g.n===1&&g.moved){out.x+=dx;out.y+=dy;if(!pend){pend=true;requestAnimationFrame(send_move)}}},{passive:false});
function lift(e){prev=0;if(!g)return;if(e.type==='touchcancel'){out={x:0,y:0}}if(e.targetTouches.length)return;
  if(e.type==='touchend'&&!g.moved&&Date.now()-g.t<300){var t=e.changedTouches[0],r=tr.getBoundingClientRect();
    if(g.n===1&&mode==='cursor'){var now=Date.now();taps=now-tapAt<350?taps%3+1:1;tapAt=now;rc('click',{count:taps})}else if(g.n===1)rc('tap',{x:(t.clientX-r.left)/r.width,y:(t.clientY-r.top)/r.height});else rc(g.n===2?'undo':'redo');buzz()}
  g=null;tr.className=''}
tr.addEventListener('touchend',lift);tr.addEventListener('touchcancel',lift);
pills();controls();
wake();connect();
</script></body></html>`;
