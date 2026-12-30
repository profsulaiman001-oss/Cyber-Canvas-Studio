/**
 * Remote and Showcase inside the app. The controller is the page electron-link.js
 * already serves, run in a same-origin frame with its socket routed natively.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Monitor, MousePointer2, Presentation, QrCode, Smartphone, X } from 'lucide-react';
import { HOME_COLORS, linkCard } from './shared';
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

// Obsidian skin for the embedded controller. Appended after the server's own CSS; electron-link.js is untouched.
const THEME = `<style>h1,.card[role=status],#ping,#toast,.tabs{display:none!important}
body{padding:0!important;background:transparent!important;max-width:none;color:#E8EDF4}
.card{background:#0e1218;border:1px solid rgba(0,245,255,.12);border-radius:20px;padding:18px}
#info{font-size:14px;color:#00f5ff;font-variant-numeric:tabular-nums;padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,.07)}
button{border-radius:16px}#sc #go,#sc .row:not(.alt) button{box-shadow:0 8px 22px -10px rgba(0,245,255,.65)}
#sc .row.alt button,#sc #black,.dock button,.grid button,#chip{background:#141a23;border:1px solid rgba(0,245,255,.16);box-shadow:none}
#cur,#nxt{border-radius:12px;background:#0B0E13}.next{padding-top:12px;border-top:1px solid rgba(255,255,255,.07)}
.seg{gap:0;border-bottom:1px solid rgba(255,255,255,.07)}
.seg button,.seg button.on{display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;gap:4px;background:none;border:0;border-bottom:2px solid transparent;border-radius:0;color:#8B98AB;font-size:11px;padding:6px 2px}
.seg button.on{color:#00f5ff;border-bottom-color:#00f5ff;text-shadow:0 0 8px rgba(0,245,255,.55)}
.seg button:after{content:"";width:4px;height:4px;border-radius:50%}.seg button.on:after{background:#00f5ff;box-shadow:0 0 6px #00f5ff}
#track{border-radius:20px;background-color:#0B0E13;border-color:rgba(0,245,255,.16)}#dial:before{background:#0B0E13}
.dock{background:#090c11;border-top:1px solid rgba(255,255,255,.07)}</style>`;
const SHIM = `<script>window.WebSocket=parent.__spxSocket;window.fetch=function(){return Promise.resolve({status:200})}</script>`;
const PAGE = server
  .slice(server.indexOf('const PAGE = `') + 14, server.lastIndexOf('`;'))
  .replace(/\\\\/g, '\\')
  .replace('<style>', `${SHIM}<style>`)
  .replace('</head>', `${THEME}</head>`);

const cyan = HOME_COLORS.accent;

interface Props { mode: 'remote' | 'showcase'; visible: boolean; onStatus: (status: 'ready' | 'paired' | 'retry') => void }

export default function LinkController({ mode, visible, onStatus }: Props) {
  const [pair, setPair] = useState(saved);
  const [status, setStatus] = useState<'ready' | 'paired' | 'retry'>(saved ? 'retry' : 'ready');
  const [latency, setLatency] = useState<number | null>(null);
  const [manual, setManual] = useState('');
  const [scanning, setScanning] = useState(false); // the camera waits for a tap
  const live = useRef<{ close(): void } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const supported = Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('LinkSocket');

  const unpair = () => { saved = null; setPair(null); setStatus('ready'); setLatency(null); setScanning(false); };

  const accept = (text: string) => {
    const next = parsePairing(text);
    if (!next) {
      toast({ title: 'Not a Spiexel pairing code', description: 'Scan the QR shown by Spiexel Link on your PC.' });
      return false;
    }
    saved = next;
    setScanning(false);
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
  useEffect(() => { onStatus(status); }, [status, onStatus]);
  // Leaving this view releases the camera, and coming back does not restart it.
  useEffect(() => { if (!visible) setScanning(false); }, [visible]);

  const view = () => (frame.current?.contentWindow as (Window & { tab?: (remote: boolean) => void }) | null)?.tab?.(mode === 'remote');
  useEffect(() => { view(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const loaded = () => {
    view();
    const body = frame.current?.contentDocument?.body;
    if (!body) return;
    new ResizeObserver(() => { if (frame.current && body.offsetHeight) frame.current.style.height = `${body.offsetHeight + 8}px`; }).observe(body);
  };

  const pill = status === 'paired' ? 'Connected PC' : 'Reconnecting';
  const dot = status === 'paired' ? '#3ddc84' : '#f5b942';
  const ModeIcon = mode === 'remote' ? MousePointer2 : Presentation;
  const muted = { color: HOME_COLORS.muted };

  if (!supported) {
    return visible ? (
      <div className="flex gap-3 rounded-2xl p-4" style={linkCard}>
        <Smartphone size={18} className="shrink-0" style={{ color: cyan }} aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold" style={{ color: HOME_COLORS.text }}>Needs the Spiexel Android app</p>
          <p className="mt-0.5 text-xs" style={muted}>Secure web pages can’t reach your PC over local Wi-Fi.</p>
        </div>
      </div>
    ) : null;
  }

  return (
    <div className="space-y-3" hidden={!visible}>
      {pair ? (
        <>
          <div className="flex items-center gap-3 rounded-2xl py-1.5 pl-3.5 pr-2" style={linkCard} role="status">
            <Monitor size={17} style={{ color: cyan }} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold" style={{ color: HOME_COLORS.text }}>{pill}</span>
              <span className="block truncate text-[11px]" style={muted}>{pair.ip}{latency !== null && `, ${latency} ms`}</span>
            </span>
            <span className="relative flex h-2 w-2" aria-hidden="true">
              {status === 'paired' && <span className="absolute inset-0 animate-ping rounded-full opacity-60 motion-reduce:hidden" style={{ background: dot }} />}
              <span className="relative h-2 w-2 rounded-full" style={{ background: dot }} />
            </span>
            <button type="button" className="min-h-10 rounded-xl px-2 text-xs font-semibold" style={{ color: cyan }} onClick={() => { live.current?.close(); unpair(); }}>Disconnect</button>
          </div>
          <iframe key={`${pair.ip}:${pair.port}:${pair.token}`} ref={frame} title="Spiexel Link controller" srcDoc={PAGE} onLoad={loaded} allow="screen-wake-lock" className="h-[70vh] w-full border-0" />
        </>
      ) : (
        <>
          <div className="flex items-center gap-3 rounded-2xl p-3.5" style={linkCard}>
            <ModeIcon size={18} className="shrink-0" style={{ color: cyan }} aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold" style={{ color: HOME_COLORS.text }}>{mode === 'remote' ? 'Studio remote' : 'Slide controller'}</p>
              <p className="text-xs" style={muted}>{mode === 'remote' ? 'Trackpad, jog dial and quick actions' : 'Previews, timer and laser pointer'}</p>
            </div>
          </div>

          <div className="space-y-3 rounded-3xl p-4" style={linkCard}>
            {visible && scanning ? (
              <div className="relative overflow-hidden rounded-xl">
                <QrScanner accept={accept} onResult={() => {}} onError={(message) => { setScanning(false); toast({ title: message }); }} />
                <style>{'@keyframes spx-scan{from{top:8%}to{top:90%}}'}</style>
                <span className="pointer-events-none absolute inset-x-6 h-px motion-reduce:hidden" style={{ background: cyan, boxShadow: `0 0 12px 2px ${cyan}`, animation: 'spx-scan 2s ease-in-out infinite alternate' }} />
              </div>
            ) : (
              <div className="flex h-36 items-center justify-center rounded-xl" style={{ background: HOME_COLORS.inset }}>
                <QrCode size={64} strokeWidth={1.25} style={muted} aria-hidden="true" />
              </div>
            )}
            <p className="text-center text-xs" style={muted}>Scan the Spiexel Link code on your PC</p>
            <button
              type="button"
              onClick={() => setScanning((on) => !on)}
              className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl text-base font-semibold active:scale-[0.98]"
              style={scanning
                ? { color: cyan, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.4)' }
                : { color: '#041014', background: cyan, boxShadow: '0 10px 28px -10px rgba(0,245,255,0.65)' }}
            >
              {scanning ? <X size={19} /> : <QrCode size={19} />}
              {scanning ? 'Stop camera' : 'Scan QR Code'}
            </button>
          </div>

          <div className="flex items-center gap-3 py-1">
            <span className="h-px flex-1 bg-white/10" />
            <span className="text-xs" style={muted}>or connect manually</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); accept(manual); }}>
            <div className="flex h-12 min-w-0 flex-1 items-center rounded-2xl border border-white/10 focus-within:border-cyan-400/60" style={{ background: HOME_COLORS.inset }}>
              <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="URL, or IP and code" aria-label="PC address and code" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="h-full min-w-0 flex-1 select-text bg-transparent pl-3.5 text-base outline-none" style={{ color: HOME_COLORS.text }} />
              <button type="button" aria-label="Paste address" className="flex h-11 w-11 shrink-0 items-center justify-center" style={muted} onClick={() => void navigator.clipboard.readText().then(setManual).catch(() => toast({ title: 'Long-press the box to paste.' }))}>
                <ClipboardPaste size={18} />
              </button>
            </div>
            <button type="submit" disabled={!manual.trim()} className="h-12 shrink-0 rounded-2xl px-4 text-sm font-semibold disabled:opacity-40" style={{ color: cyan, background: 'rgba(0,245,255,0.08)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.35)' }}>Connect</button>
          </form>
        </>
      )}
    </div>
  );
}
