/**
 * Offline "Send to Phone": a temporary HTTP server on the local network that
 * serves ONE in-memory .spx archive to whoever holds the session code.
 * Nothing touches the disk or the internet.
 */
import { ipcMain } from 'electron';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import os from 'node:os';

const PREFERRED_PORT = 47821;
const TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BYTES = 512 * 1024 * 1024;
const MAX_BAD_CODES = 20;
// No 0/o/1/l/i: the code may be typed by hand.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const VIRTUAL_ADAPTER = /virtual|vmware|vbox|vethernet|hyper-v|docker|wsl|^br-|^veth|^tun|^tap|^utun|zerotier|tailscale|bluetooth/i;

let session = null;
/** Hands a project uploaded by the phone to the app's "open file" queue. */
let deliver = () => {};

const isPrivate = (ip) => /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

/** Private IPv4 addresses of this PC, the most likely Wi-Fi / hotspot one first. */
function lanAddresses() {
  const found = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal || (entry.family !== 'IPv4' && entry.family !== 4) || !isPrivate(entry.address)) continue;
      let score = VIRTUAL_ADAPTER.test(name) ? 10 : 0;
      if (entry.address.startsWith('169.254.')) score += 5;
      if (!/wi-?fi|wlan|wireless|^wl|^en/i.test(name)) score += 1;
      found.push({ address: entry.address, score });
    }
  }
  return found.sort((a, b) => a.score - b.score).map((f) => f.address);
}

function stop(state = 'stopped') {
  const current = session;
  if (!current) return;
  session = null;
  clearTimeout(current.timer);
  current.server.close();
  current.server.closeAllConnections?.();
  current.notify(state);
}

function codeMatches(given, expected) {
  const a = Buffer.from(String(given).toLowerCase());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function serve(current, request, response) {
  const url = new URL(request.url ?? '/', 'http://handoff.local');
  const remote = (request.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const upload = current.mode === 'receive';
  if (request.method !== (upload ? 'POST' : 'GET') || url.pathname !== (upload ? '/upload.spx' : '/handoff.spx') || !(isPrivate(remote) || remote === '127.0.0.1')) {
    response.writeHead(404).end();
    return;
  }
  if (!codeMatches(url.searchParams.get('token') ?? '', current.token)) {
    request.resume(); // drain, so the phone can read the reply
    response.writeHead(403).end();
    current.badCodes += 1;
    if (current.badCodes >= MAX_BAD_CODES && session === current) stop();
    return;
  }
  if (upload) return receive(current, request, response);
  response.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': current.body.length,
    'Cache-Control': 'no-store',
    'X-Spiexel-Name': encodeURIComponent(current.fileName),
    Connection: 'close',
  });
  current.notify('sending');
  // "finish" = every byte was handed to the network; an early "close" is a dropped transfer.
  response.on('finish', () => { if (session === current) current.notify('sent'); });
  response.on('close', () => { if (!response.writableFinished && session === current) current.notify('waiting'); });
  response.end(current.body);
}

/** One upload per session, held in memory and then handed to the app. */
function receive(current, request, response) {
  const length = Number(request.headers['content-length']);
  if (current.busy || !(length > 0 && length <= MAX_BYTES)) {
    request.resume();
    response.writeHead(current.busy ? 409 : 413, { Connection: 'close' }).end();
    return;
  }
  current.busy = true;
  clearTimeout(current.timer); // don't expire in the middle of a transfer
  current.notify('sending');
  const chunks = [];
  let total = 0;
  request.on('data', (chunk) => { chunks.push(chunk); total += chunk.length; });
  request.on('close', () => {
    if (session !== current || request.complete) return;
    current.busy = false; // dropped: wait for another try
    current.timer = setTimeout(() => stop('expired'), current.expiresAt - Date.now());
    current.notify('waiting');
  });
  request.on('end', () => {
    if (session !== current) return;
    const data = Buffer.concat(chunks);
    if (total !== length || data.readUInt32LE(0) !== 0x04034b50) {
      current.busy = false;
      current.timer = setTimeout(() => stop('expired'), current.expiresAt - Date.now());
      current.notify('waiting');
      response.writeHead(400, { Connection: 'close' }).end();
      return;
    }
    let fileName = 'phone-project.spx';
    try { fileName = decodeURIComponent(request.headers['x-spiexel-name'] ?? '') || fileName; } catch { /* keep default */ }
    deliver({ fileName: fileName.slice(0, 100), data });
    response.on('close', () => { if (session === current) stop('sent'); });
    response.writeHead(200, { Connection: 'close', 'Content-Length': 0 }).end();
  });
}

const listen = (server, port) =>
  new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(port, '0.0.0.0', () => {
      server.off('error', onError);
      resolve(server.address().port);
    });
  });

async function start(sender, mode, fileName = '', bytes = new Uint8Array()) {
  if (mode === 'send' && (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_BYTES)) {
    throw new Error('This project is too large or could not be read.');
  }
  stop();
  const addresses = lanAddresses();
  if (!addresses.length) throw new Error('No local network found. Join Wi-Fi or a phone hotspot, then try again.');

  const id = randomBytes(8).toString('hex');
  const current = {
    mode,
    expiresAt: Date.now() + TIMEOUT_MS,
    token: Array.from(randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join(''),
    fileName: String(fileName).slice(0, 100),
    body: Buffer.from(bytes),
    badCodes: 0,
    notify: (state) => { if (!sender.isDestroyed()) sender.send('handoff:status', { id, state }); },
  };
  current.server = http.createServer((req, res) => serve(current, req, res));

  let port;
  try {
    port = await listen(current.server, PREFERRED_PORT);
  } catch {
    port = await listen(current.server, 0);
  }
  stop(); // a second start may have finished while this one was binding
  session = current;
  current.timer = setTimeout(() => stop('expired'), TIMEOUT_MS);
  return { id, port, token: current.token, addresses, expiresAt: current.expiresAt };
}

export function registerHandoffHandlers(onReceived) {
  deliver = onReceived;
  ipcMain.handle('handoff:start', (event, fileName, bytes) => start(event.sender, 'send', fileName, bytes));
  ipcMain.handle('handoff:receive', (event) => start(event.sender, 'receive'));
  ipcMain.handle('handoff:stop', () => stop());
}

export const stopHandoff = () => stop();
