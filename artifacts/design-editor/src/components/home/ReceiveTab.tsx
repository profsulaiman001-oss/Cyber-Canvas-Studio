import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, History, Loader2, QrCode, X } from 'lucide-react';
import QrScanner from '@/components/handoff/QrScanner';
import { IncomingFile } from '@/components/handoff/ReceiveFromPcSheet';
import { useToast } from '@/hooks/use-toast';
import { canReceiveFromPc, parseHandoff, type HandoffTarget } from '@/lib/handoff';
import { readLastPc, rememberPc } from '@/lib/lastPc';
import { HOME_COLORS, panelStyle } from './shared';

/** The desktop app ends a sharing session, and its code, after this long. */
const SESSION_MS = 5 * 60 * 1000;

const CORNERS = [
  'left-0 top-0 rounded-tl-2xl border-l-2 border-t-2',
  'right-0 top-0 rounded-tr-2xl border-r-2 border-t-2',
  'bottom-0 left-0 rounded-bl-2xl border-b-2 border-l-2',
  'bottom-0 right-0 rounded-br-2xl border-b-2 border-r-2',
];

/** Full-page "Receive from PC": scan the desktop QR code, or type its address. */
export default function ReceiveTab() {
  const { toast } = useToast();
  const available = canReceiveFromPc();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastPc, setLastPc] = useState(readLastPc);
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  /** Ask for a fresh code, with the known address already filled in. */
  const askForCode = ({ host, port }: HandoffTarget) => {
    setText(`${host}:${port} `);
    inputRef.current?.focus();
  };

  const download = async (target: HandoffTarget): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setScanning(false);
    setError('');
    setBusy(true);
    try {
      // The native side queues the file; useIncomingFiles validates and opens it.
      await IncomingFile.download(target);
      rememberPc(target);
      setLastPc(readLastPc());
      setText('');
      return true;
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : '';
      const message = /not implemented/i.test(raw) ? 'Update the Spiexel app to use this.' : raw || 'The transfer failed.';
      if (mountedRef.current) setError(message);
      else toast({ title: 'Couldn’t receive from PC', description: message, variant: 'destructive' });
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const receive = (input: string) => {
    setScanning(false);
    const target = parseHandoff(input, 'download');
    if (!target) {
      setError('Enter the address and code as your PC shows them, like 192.168.1.5:47821 abcd2345.');
      return;
    }
    void download(target);
  };

  const reconnect = async () => {
    if (!lastPc) return;
    if (Date.now() - lastPc.savedAt < SESSION_MS) {
      if (!(await download(lastPc))) askForCode(lastPc);
    } else {
      setError('Add the new code shown on your PC, then tap Receive.');
      askForCode(lastPc);
    }
  };

  const paste = async () => {
    setError('');
    try {
      const value = (await navigator.clipboard.readText()).trim();
      if (value) setText(value);
      else setError('The clipboard is empty.');
    } catch {
      // Some Android WebViews block clipboard reads; the system menu still works.
      setError('Press and hold the field to paste.');
    }
    inputRef.current?.focus();
  };

  return (
    <section className="relative mx-auto flex w-full max-w-md flex-col pb-4" aria-labelledby="receive-title" data-testid="receive-page">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-4 -top-4 h-56"
        style={{ background: 'radial-gradient(50% 60% at 50% 30%, rgba(0,245,255,0.14) 0%, rgba(0,245,255,0) 100%)' }}
      />

      <div className="relative flex flex-col items-center gap-3 pb-4 pt-1 text-center">
        <h2 id="receive-title" className="text-2xl font-semibold tracking-tight" style={{ color: HOME_COLORS.text }}>Receive from PC</h2>
        <p
          className="flex h-7 items-center gap-2 rounded-full px-3 text-xs font-medium"
          style={{ color: available ? HOME_COLORS.accent : HOME_COLORS.muted, background: HOME_COLORS.inset, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.18)' }}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full"
            style={available ? { background: HOME_COLORS.accent, boxShadow: `0 0 8px ${HOME_COLORS.accent}` } : { background: HOME_COLORS.muted }}
          />
          {available ? 'Ready on local Wi-Fi' : 'Needs the Android app'}
        </p>
      </div>

      <div className="relative flex flex-col items-center gap-3.5 rounded-3xl p-4" style={panelStyle}>
        <div className={`relative w-full p-3 ${scanning ? '' : 'max-w-[184px]'}`}>
          {CORNERS.map((corner) => (
            <span
              key={corner}
              aria-hidden="true"
              className={`pointer-events-none absolute h-8 w-8 ${corner}`}
              style={{ borderColor: HOME_COLORS.accent, filter: 'drop-shadow(0 0 5px rgba(0,245,255,0.45))' }}
            />
          ))}
          {scanning ? (
            <QrScanner onResult={receive} onError={(message) => { setScanning(false); setError(message); }} />
          ) : (
            <div className="flex aspect-square items-center justify-center rounded-xl" style={{ background: HOME_COLORS.inset }}>
              {busy
                ? <Loader2 size={44} className="animate-spin motion-reduce:animate-none" style={{ color: HOME_COLORS.accent }} />
                : <QrCode size={72} strokeWidth={1.25} style={{ color: HOME_COLORS.muted }} />}
            </div>
          )}
        </div>

        <p className="text-center text-xs" style={{ color: HOME_COLORS.muted }} role="status">
          {busy ? 'Receiving project…' : 'On your PC, choose File, then Send to Phone'}
        </p>

        <button
          type="button"
          disabled={!available || busy}
          onClick={() => { setError(''); setScanning((on) => !on); }}
          className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl text-base font-semibold transition-transform active:translate-y-px active:scale-[0.98] disabled:opacity-40"
          style={scanning
            ? { color: HOME_COLORS.accent, boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.4)' }
            : { color: '#041014', background: HOME_COLORS.accent, boxShadow: 'inset 0 -3px 0 rgba(0,0,0,0.18), 0 10px 28px -10px rgba(0,245,255,0.65)' }}
          data-testid="receive-scan"
        >
          {scanning ? <X size={19} /> : <QrCode size={19} />}
          {scanning ? 'Stop camera' : 'Scan QR Code'}
        </button>
      </div>

      <div className="flex items-center gap-3 py-4">
        <span className="h-px flex-1 bg-white/10" />
        <span className="text-xs" style={{ color: HOME_COLORS.muted }}>or connect manually</span>
        <span className="h-px flex-1 bg-white/10" />
      </div>

      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); receive(text); }}>
        <div
          className="flex h-12 min-w-0 flex-1 items-center rounded-2xl border border-white/10 focus-within:border-cyan-400/60"
          style={{ background: HOME_COLORS.inset }}
        >
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={!available}
            placeholder="URL, or IP and code"
            aria-label="PC address and code"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            className="h-full min-w-0 flex-1 select-text bg-transparent pl-3.5 text-base outline-none disabled:opacity-40"
            style={{ color: HOME_COLORS.text }}
          />
          <button
            type="button"
            onClick={() => void paste()}
            disabled={!available || busy}
            aria-label="Paste address"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl active:bg-white/10 disabled:opacity-40"
            style={{ color: HOME_COLORS.muted }}
          >
            <ClipboardPaste size={18} />
          </button>
        </div>
        <button
          type="submit"
          disabled={!available || busy || !text.trim()}
          className="h-12 shrink-0 rounded-2xl px-4 text-sm font-semibold active:scale-[0.98] disabled:opacity-40"
          style={{ color: HOME_COLORS.accent, background: 'rgba(0,245,255,0.08)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.35)' }}
          data-testid="receive-submit"
        >
          Receive
        </button>
      </form>

      {error && <p className="mt-3 text-xs text-red-400" role="alert">{error}</p>}

      {available && lastPc && (
        <button
          type="button"
          onClick={() => void reconnect()}
          disabled={busy}
          className="mt-3 flex min-h-[40px] max-w-full items-center gap-2 self-start rounded-full px-3.5 text-xs font-medium active:bg-white/10 disabled:opacity-40"
          style={{ color: HOME_COLORS.text, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)' }}
          data-testid="receive-reconnect"
        >
          <History size={14} style={{ color: HOME_COLORS.accent }} />
          <span className="truncate">Reconnect to {lastPc.host}</span>
        </button>
      )}
    </section>
  );
}
