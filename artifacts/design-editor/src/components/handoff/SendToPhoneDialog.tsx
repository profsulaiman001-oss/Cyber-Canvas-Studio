import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Check, Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { handoffHttpUrl, handoffQrPayload } from '@/lib/handoff';
import { sanitizeSpxName } from '@/utils/spxProject';
import type { HandoffSession, HandoffStatus } from '@/utils/spxPlatform';

interface Props {
  /** Omitted: receive a project from the phone instead of sending one. */
  serialize?: () => Promise<{ bytes: Uint8Array; name: string }>;
  onClose: () => void;
}

type State = HandoffStatus['state'] | 'preparing' | 'error';

const LABELS: Record<State, string> = {
  preparing: 'Packing your project…',
  waiting: 'Waiting for phone…',
  sending: 'Sending…',
  sent: 'Sent!',
  stopped: 'Sharing stopped',
  expired: 'Sharing timed out after 5 minutes',
  error: 'Couldn’t start sharing',
};

/** Mounted only while open: unmounting always shuts the server down. */
export default function SendToPhoneDialog({ serialize, onClose }: Props) {
  const [session, setSession] = useState<HandoffSession | null>(null);
  const [state, setState] = useState<State>('preparing');
  const [error, setError] = useState('');
  const [address, setAddress] = useState('');
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());
  const runRef = useRef(0);
  const idRef = useRef('');
  const receiving = !serialize;
  const action = receiving ? 'upload' : 'download';
  const serializeRef = useRef(serialize);
  serializeRef.current = serialize;

  const start = useCallback(async () => {
    const desktop = window.spiexelDesktop;
    if (!desktop?.startHandoff) return;
    const run = ++runRef.current;
    setState('preparing');
    setSession(null);
    try {
      const project = await serializeRef.current?.();
      if (run !== runRef.current) return;
      const next = project
        ? await desktop.startHandoff(`${sanitizeSpxName(project.name)}.spx`, project.bytes)
        : await desktop.startHandoffReceive!();
      // Closed while starting: don't leave a server behind.
      if (run !== runRef.current) { void desktop.stopHandoff?.(); return; }
      idRef.current = next.id;
      setSession(next);
      setAddress(next.addresses[0]);
      setState('waiting');
    } catch (cause) {
      if (run !== runRef.current) return;
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '');
      setState('error');
    }
  }, []);

  useEffect(() => {
    const unsubscribe = window.spiexelDesktop?.onHandoffStatus?.((status) => {
      if (status.id === idRef.current) setState(status.state);
    });
    void start();
    return () => {
      runRef.current += 1;
      unsubscribe?.();
      void window.spiexelDesktop?.stopHandoff?.();
    };
  }, [start]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const live = !!session && (state === 'waiting' || state === 'sending' || (state === 'sent' && !receiving));
  const target = session ? { host: address, port: session.port, token: session.token } : null;
  const payload = target ? handoffQrPayload(target, action) : '';

  const qrPath = useMemo(() => {
    if (!payload) return { d: '', size: 0 };
    const qr = qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < count; y += 1) {
      for (let x = 0; x < count; x += 1) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    }
    return { d, size: count + 8 }; // 4-module quiet zone
  }, [payload]);

  const seconds = session ? Math.max(0, Math.round((session.expiresAt - now) / 1000)) : 0;

  const copy = async () => {
    if (!target) return;
    try {
      await navigator.clipboard.writeText(handoffHttpUrl(target, action));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* the address stays selectable */ }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="max-w-[380px] gap-3 border-cyan-400/20 bg-[#11141A]/95 backdrop-blur-xl"
        data-testid="send-to-phone-dialog"
      >
        <DialogTitle className="text-base">{receiving ? 'Receive from Phone' : 'Send to Phone'}</DialogTitle>
        <DialogDescription className="text-xs">
          Put both devices on the same Wi-Fi or hotspot, then open “{receiving ? 'Send to PC' : 'Receive from PC'}” in Spiexel on your phone.
        </DialogDescription>

        {live && target ? (
          <>
            <svg
              viewBox={`0 0 ${qrPath.size} ${qrPath.size}`}
              className="mx-auto h-60 w-60 rounded-xl bg-white shadow-[0_0_32px_-8px_rgba(0,245,255,0.55)]"
              shapeRendering="crispEdges"
              role="img"
              aria-label="QR code for the transfer"
            >
              <path d={qrPath.d} fill="#0d1117" />
            </svg>
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-2">
              <code className="min-w-0 flex-1 select-text break-all text-[11px]">{handoffHttpUrl(target, action)}</code>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={copy} aria-label="Copy address">
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              To type it instead: <span className="select-text font-medium text-foreground">{address}:{session.port} {session.token}</span>
            </p>
            {session.addresses.length > 1 && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Not connecting? Try another network
                <select
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  className="rounded-md border border-white/10 bg-[#0d1117] px-2 py-1 text-foreground"
                >
                  {session.addresses.map((ip) => <option key={ip}>{ip}</option>)}
                </select>
              </label>
            )}
            <p className="text-[11px] text-muted-foreground">If Windows asks, allow Spiexel on private networks.</p>
          </>
        ) : (
          <div className="flex h-40 items-center justify-center text-center text-xs text-muted-foreground">
            {state === 'preparing' ? <Loader2 className="animate-spin text-[#00F5FF]" /> : state === 'sent' ? 'Project received and opening.' : error}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-[#00F5FF]" role="status">
            {receiving && state === 'sent' ? 'Received!' : receiving && state === 'sending' ? 'Receiving…' : receiving && state === 'preparing' ? 'Starting…' : receiving && state === 'stopped' ? 'Stopped' : LABELS[state]}
            {live && <span className="ml-2 tabular-nums text-muted-foreground">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>}
          </p>
          {live ? (
            <Button size="sm" variant="outline" onClick={onClose}>{receiving ? 'Stop' : 'Stop Sharing'}</Button>
          ) : state !== 'preparing' ? (
            <Button size="sm" onClick={() => { setError(''); void start(); }}>{receiving ? 'Receive again' : 'Share again'}</Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
