import { useState, useSyncExternalStore } from 'react';
import { registerPlugin } from '@capacitor/core';
import { Loader2, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { closeReceiveFromPc, isReceiveOpen, parseHandoff, subscribeReceive } from '@/lib/handoff';
import QrScanner from './QrScanner';

// The download lands in the "Open with" queue, so useIncomingFiles validates and opens it.
const IncomingFile = registerPlugin<{ download: (options: { host: string; port: number; token: string }) => Promise<void> }>('IncomingFile');

function ReceiveForm() {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);

  const receive = async (input: string) => {
    if (busy) return;
    setScanning(false);
    const target = parseHandoff(input);
    if (!target) {
      setError('Enter the address and code exactly as your PC shows them, for example 192.168.1.5:47821 abcd2345.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await IncomingFile.download(target);
      closeReceiveFromPc();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(/not implemented/i.test(message) ? 'Update the Spiexel app to receive from your PC.' : message || 'The transfer failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {scanning ? (
        <QrScanner onResult={(value) => void receive(value)} onError={(message) => { setScanning(false); setError(message); }} />
      ) : null}
      <Button className="h-11 gap-2" disabled={busy} onClick={() => { setError(''); setScanning((on) => !on); }}>
        <QrCode size={16} /> {scanning ? 'Stop camera' : 'Scan QR code'}
      </Button>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void receive(text); }}>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Or paste URL / type address and code"
          aria-label="PC address and code"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-base outline-none focus:border-cyan-400/60"
        />
        <Button type="submit" variant="outline" className="h-11" disabled={busy || !text.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : 'Receive'}
        </Button>
      </form>
      {busy && <p className="text-xs text-[#00F5FF]" role="status">Receiving project…</p>}
      {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
    </div>
  );
}

export default function ReceiveFromPcSheet() {
  const open = useSyncExternalStore(subscribeReceive, isReceiveOpen);
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) closeReceiveFromPc(); }}>
      <SheetContent
        side="bottom"
        className="max-h-[90dvh] overflow-y-auto rounded-t-3xl border-cyan-400/20 bg-[#11141A]/95 backdrop-blur-xl"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 20px)' }}
        data-testid="receive-from-pc-sheet"
      >
        <SheetTitle className="text-base">Receive from PC</SheetTitle>
        <SheetDescription className="mb-4 text-xs">
          On your PC choose File, then Send to Phone (QR). Keep both devices on the same Wi-Fi or hotspot.
        </SheetDescription>
        <ReceiveForm />
      </SheetContent>
    </Sheet>
  );
}
