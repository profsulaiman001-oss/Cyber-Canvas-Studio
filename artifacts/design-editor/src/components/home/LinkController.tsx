/**
 * Remote and Showcase inside the app. The controller is the page electron-link.js
 * already serves, run in a same-origin frame with its socket routed natively.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import server from '../../../electron-link.js?raw';
import QrScanner from '@/components/handoff/QrScanner';
import { toast } from '@/hooks/use-toast';
import { parsePairing, type Pairing } from '@/lib/linkPairing';

interface SocketEvent { id: string; type: 'open' | 'message' | 'close'; data?: string; code: number }
const Native = registerPlugin<{
  open(o: Pairing & { id: string }): Promise<void>;
  send(o: { data: string }): Promise<void>;
  close(): Promise<void>;
  addListener(name: 'socket', cb: (e: SocketEvent) => void): Promise<PluginListenerHandle>;
}>('LinkSocket');

let saved: Pairing | null = null; // survives tab switches, not an app restart

const THEME = `<style>h1,.card[role=status],#ping,#toast,.tabs{display:none!important}
body{padding:0!important;background:transparent!important;max-width:none}.card{border-radius:18px}</style>`;
const SHIM = `<script>window.WebSocket=parent.__spxSocket;window.fetch=function(){return Promise.resolve({status:200})}</script>`;
const PAGE = server
  .slice(server.indexOf('const PAGE = `') + 14, server.lastIndexOf('`;'))
  .replace(/\\\\/g, '\\')
  .replace('<style>', `${SHIM}<style>`)
  .replace('</head>', `${THEME}</head>`);

const cyan = '#00e5ff';
const card = { background: 'linear-gradient(160deg,#151b24,#0b0f15)', border: '1px solid rgba(0,229,255,.22)' };

export default function LinkController({ mode, visible }: { mode: 'remote' | 'showcase'; visible: boolean }) {
  const [pair, setPair] = useState(saved);
  const [status, setStatus] = useState<'ready' | 'paired' | 'retry'>(saved ? 'retry' : 'ready');
  const [latency, setLatency] = useState<number | null>(null);
  const [manual, setManual] = useState('');
  const [scanning, setScanning] = useState(true);
  const live = useRef<{ close(): void } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const supported = Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('LinkSocket');

  const unpair = () => { saved = null; setPair(null); setStatus('ready'); setLatency(null); setScanning(true); };

  const accept = (text: string) => {
    const next = parsePairing(text);
    if (!next) {
      toast({ title: 'Not a Spiexel pairing code', description: 'Scan the QR shown by Spiexel Link on your PC.' });
      return false;
    }
    saved = next;
    setPair(next);
    setStatus('retry');
    return true;
  };

  // Installed before the frame renders, so its script can construct sockets.
  useMemo(() => {
    if (!pair) return;
    let count = 0;
    class Socket {
      readyState = 0;
      onopen?: () => void;
      onmessage?: (e: { data: string }) => void;
      onclose?: (e: { code: number }) => void;
      private id = `${Date.now()}-${++count}`;
      private listener?: Promise<PluginListenerHandle>;
      private timer = 0;
      private pinged = 0;
      constructor() {
        live.current = this;
        this.listener = Native.addListener('socket', (e) => {
          if (e.id !== this.id) return;
          if (e.type === 'open') {
            this.readyState = 1;
            setStatus('paired');
            this.timer = window.setInterval(() => {
              this.pinged = performance.now();
              this.send(JSON.stringify({ channel: 'link', action: 'ping', ts: Date.now() }));
            }, 3000);
            this.onopen?.();
          } else if (e.type === 'message') {
            if (this.pinged && e.data?.includes('"action":"pong"')) {
              setLatency(Math.round(performance.now() - this.pinged));
              this.pinged = 0;
            }
            this.onmessage?.({ data: e.data ?? '' });
          } else {
            this.dispose();
            setStatus('retry');
            setLatency(null);
            if (e.code === 4401 || e.code === 1001) {
              toast({ title: e.code === 4401 ? 'Pairing rejected' : 'PC stopped Spiexel Link', description: 'Scan the new QR code.' });
              unpair();
            } else this.onclose?.({ code: e.code });
          }
        });
        void this.listener.then(() => Native.open({ ...pair!, id: this.id })).catch(unpair);
      }
      send(data: string) { void Native.send({ data }).catch(() => {}); }
      private dispose() { this.readyState = 3; clearInterval(this.timer); void this.listener?.then((l) => l.remove()); }
      close() { this.dispose(); void Native.close(); }
    }
    (window as unknown as { __spxSocket: unknown }).__spxSocket = Socket;
  }, [pair]);

  useEffect(() => () => live.current?.close(), []);

  const view = () => (frame.current?.contentWindow as (Window & { tab?: (remote: boolean) => void }) | null)?.tab?.(mode === 'remote');
  useEffect(() => { view(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const loaded = () => {
    view();
    const body = frame.current?.contentDocument?.body;
    if (!body) return;
    new ResizeObserver(() => { if (frame.current && body.offsetHeight) frame.current.style.height = `${body.offsetHeight + 8}px`; }).observe(body);
  };

  const pill = status === 'paired' ? 'Paired' : status === 'retry' ? 'Reconnecting' : 'Ready on local Wi-Fi';

  if (!supported) {
    return visible ? <p className="rounded-2xl p-4 text-sm text-slate-300" style={card}>Remote and Showcase need the Spiexel Android app: secure web pages can’t reach your PC over local Wi-Fi.</p> : null;
  }

  return (
    <div className="space-y-3" hidden={!visible}>
      <div className="flex items-center gap-2 rounded-2xl px-3 py-2 text-xs text-slate-200" style={card} role="status">
        <span className="h-2 w-2 rounded-full" style={{ background: status === 'paired' ? '#3ddc84' : status === 'retry' ? '#f5b942' : cyan }} />
        <span className="min-w-0 flex-1 truncate">{pill}{pair && ` · ${pair.ip}`}{latency !== null && ` · ${latency} ms`}</span>
        {pair && <button type="button" className="min-h-9 font-semibold" style={{ color: cyan }} onClick={() => { live.current?.close(); unpair(); }}>Disconnect</button>}
      </div>

      {pair ? (
        <iframe key={`${pair.ip}:${pair.port}:${pair.token}`} ref={frame} title="Spiexel Link controller" srcDoc={PAGE} onLoad={loaded} allow="screen-wake-lock" className="h-[70vh] w-full border-0" />
      ) : (
        <>
          <p className="text-center text-sm text-slate-300">
            {mode === 'remote' ? 'Scan your PC’s QR to use this phone as a trackpad and jog dial.' : 'Scan your PC’s QR to control your slides from this phone.'}
          </p>
          <div className="relative overflow-hidden rounded-3xl p-3" style={{ ...card, boxShadow: '0 0 48px -12px rgba(0,229,255,.45)' }}>
            {visible && scanning ? (
              <>
                <QrScanner accept={accept} onResult={() => {}} onError={(message) => { setScanning(false); toast({ title: message }); }} />
                <style>{'@keyframes spx-scan{from{top:8%}to{top:90%}}'}</style>
                <span className="pointer-events-none absolute inset-x-8 h-px motion-reduce:hidden" style={{ background: cyan, boxShadow: `0 0 12px 2px ${cyan}`, animation: 'spx-scan 2s ease-in-out infinite alternate' }} />
                {['left-5 top-5 border-l-2 border-t-2', 'right-5 top-5 border-r-2 border-t-2', 'bottom-5 left-5 border-b-2 border-l-2', 'bottom-5 right-5 border-b-2 border-r-2'].map((c) => (
                  <span key={c} className={`pointer-events-none absolute h-7 w-7 rounded-sm border-cyan-400 ${c}`} />
                ))}
              </>
            ) : (
              <button type="button" className="h-32 w-full text-sm font-semibold" style={{ color: cyan }} onClick={() => setScanning(true)}>Scan QR code</button>
            )}
          </div>
          <div className="flex gap-2">
            <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="URL, or IP and code" className="h-11 min-w-0 flex-1 rounded-xl bg-transparent px-3 text-sm text-slate-100" style={card} />
            <button type="button" className="h-11 rounded-xl px-3 text-xs font-semibold text-slate-200" style={card} onClick={() => void navigator.clipboard.readText().then(setManual).catch(() => toast({ title: 'Long-press the box to paste.' }))}>Paste</button>
            <button type="button" className="h-11 rounded-xl px-3 text-xs font-semibold" style={{ background: cyan, color: '#041014' }} onClick={() => accept(manual)}>Connect</button>
          </div>
        </>
      )}
    </div>
  );
}
