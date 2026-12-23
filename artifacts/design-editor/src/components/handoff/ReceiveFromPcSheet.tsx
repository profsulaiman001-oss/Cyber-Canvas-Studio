import { useState, useSyncExternalStore } from 'react';
import { registerPlugin } from '@capacitor/core';
import { Loader2, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { closeHandoffSheet, getHandoffSheet, parseHandoff, subscribeHandoffSheet, type HandoffSheet } from '@/lib/handoff';
import { useToast } from '@/hooks/use-toast';
import { sanitizeSpxName } from '@/utils/spxProject';
import QrScanner from './QrScanner';

type Target = { host: string; port: number; token: string };

/** Stage the project in the cache in small pieces, so big files don't cross the bridge at once. */
async function uploadProject(target: Target, serialize: () => Promise<{ bytes: Uint8Array; name: string }>) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { bytes, name } = await serialize();
  const file = { path: 'handoff-upload.spx', directory: Directory.Cache };
  const STEP = 3 * 256 * 1024;
  try {
    for (let offset = 0; offset < bytes.length; offset += STEP) {
      const data = btoa(Array.from(bytes.subarray(offset, offset + STEP), (b) => String.fromCharCode(b)).join(''));
      if (offset === 0) await Filesystem.writeFile({ ...file, data });
      else await Filesystem.appendFile({ ...file, data });
    }
    const { uri } = await Filesystem.getUri(file);
    await IncomingFile.upload({ ...target, uri, name: `${sanitizeSpxName(name)}.spx` });
  } finally {
    await Filesystem.deleteFile(file).catch(() => undefined);
  }
}

// The download lands in the "Open with" queue, so useIncomingFiles validates and opens it.
export const IncomingFile = registerPlugin<{
  download: (options: Target) => Promise<void>;
  upload: (options: Target & { uri: string; name: string }) => Promise<void>;
}>('IncomingFile');

function HandoffForm({ sheet }: { sheet: NonNullable<HandoffSheet> }) {
  const { toast } = useToast();
  const sending = sheet.action === 'upload';
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);

  const receive = async (input: string) => {
    if (busy) return;
    setScanning(false);
    const target = parseHandoff(input, sheet.action);
    if (!target) {
      setError('Enter the address and code exactly as your PC shows them, for example 192.168.1.5:47821 abcd2345.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      if (sheet.action === 'upload') {
        await uploadProject(target, sheet.serialize);
        toast({ title: 'Sent to PC', description: 'It opens there as a new project.' });
      } else {
        await IncomingFile.download(target);
      }
      closeHandoffSheet();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(/not implemented/i.test(message) ? 'Update the Spiexel app to use this.' : message || 'The transfer failed.');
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
          {busy ? <Loader2 className="animate-spin" /> : sending ? 'Send' : 'Receive'}
        </Button>
      </form>
      {busy && <p className="text-xs text-[#00F5FF]" role="status">{sending ? 'Sending project…' : 'Receiving project…'}</p>}
      {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
    </div>
  );
}

export default function ReceiveFromPcSheet() {
  const sheet = useSyncExternalStore(subscribeHandoffSheet, getHandoffSheet);
  const sending = sheet?.action === 'upload';
  return (
    <Sheet open={!!sheet} onOpenChange={(next) => { if (!next) closeHandoffSheet(); }}>
      <SheetContent
        side="bottom"
        className="max-h-[90dvh] overflow-y-auto rounded-t-3xl border-cyan-400/20 bg-[#11141A]/95 backdrop-blur-xl"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 20px)' }}
        data-testid="handoff-sheet"
      >
        <SheetTitle className="text-base">{sending ? 'Send to PC' : 'Receive from PC'}</SheetTitle>
        <SheetDescription className="mb-4 text-xs">
          On your PC choose File, then {sending ? 'Receive from Phone' : 'Send to Phone'} (QR). Keep both devices on the same Wi-Fi or hotspot.
        </SheetDescription>
        {sheet && <HandoffForm key={sheet.action} sheet={sheet} />}
      </SheetContent>
    </Sheet>
  );
}
