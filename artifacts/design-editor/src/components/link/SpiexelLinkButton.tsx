import { useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { pairingUri } from '@/lib/linkPairing';
import { isLinkSupported, useSpiexelLink } from '@/lib/spiexelLink';

const COLORS = { off: '#8b949e', starting: '#f5b942', waiting: '#f5b942', connected: '#3ddc84', disconnected: '#ff5d6c', error: '#ff5d6c' };
const LABELS = { off: 'Stopped', starting: 'Starting', waiting: 'Waiting', connected: 'Connected', disconnected: 'Disconnected', error: 'Error' };

export default function SpiexelLinkButton() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { linkStatus, connectedDeviceCount, devices, session, error, startLink, stopLink } = useSpiexelLink();
  const supported = isLinkSupported();
  const url = session ? `http://${session.address}:${session.port}/?token=${session.token}` : '';

  const qr = useMemo(() => {
    if (!url) return null;
    const code = qrcode(0, 'M');
    code.addData(pairingUri(session!.address, session!.port, session!.token));
    code.make();
    const count = code.getModuleCount();
    let d = '';
    for (let y = 0; y < count; y += 1) {
      for (let x = 0; x < count; x += 1) if (code.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    }
    return { d, size: count + 8 };
  }, [url]);

  const show = () => {
    setOpen(true);
    if (supported && (linkStatus === 'off' || linkStatus === 'error')) void startLink();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* the address stays selectable */ }
  };

  return (
    <>
      <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={show} data-testid="button-spiexel-link">
        <Smartphone size={14} />
        Spiexel Link
        {linkStatus !== 'off' && <span className="h-2 w-2 rounded-full" style={{ background: COLORS[linkStatus] }} />}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-[380px] gap-3 overflow-y-auto border-cyan-400/20 bg-[#11141A]/95 backdrop-blur-xl" data-testid="spiexel-link-dialog">
          <DialogTitle className="text-base">Spiexel Link</DialogTitle>
          {!supported ? (
            <DialogDescription className="text-sm">
              Hosting over local Wi-Fi needs the Spiexel Desktop app (.exe). A browser or installed web app can’t run the local server.
            </DialogDescription>
          ) : (
            <>
              <DialogDescription className="text-xs">
                Put your phone on the same Wi-Fi or hotspot, then scan with its camera. If Windows asks, allow Spiexel on your network.
              </DialogDescription>
              <div className="flex items-center gap-2 text-sm" role="status">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[linkStatus] }} />
                {LABELS[linkStatus]}
                <span className="ml-auto text-xs text-muted-foreground">Devices connected: {connectedDeviceCount}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-cyan-400/20 p-2 text-xs" data-testid="link-remote-status">
                <span>Remote</span>
                <span className={connectedDeviceCount ? 'text-[#00e5ff]' : 'text-muted-foreground'}>
                  {connectedDeviceCount ? 'Ready: open Link on your phone' : 'No phone connected'}
                </span>
              </div>
              {devices.map((d) => (
                <div key={d.id} className="flex items-center gap-2 text-xs" data-testid="link-device">
                  <span className="min-w-0 flex-1 truncate font-medium">{d.name || 'Phone'}</span>
                  <span className="text-muted-foreground">{d.ip}</span>
                  <span className="tabular-nums text-muted-foreground">{d.rttMs === null ? 'measuring' : `${d.rttMs} ms`}</span>
                </div>
              ))}
              {error && <p className="text-xs text-red-400">{error}</p>}
              {session && qr && (
                <>
                  <svg viewBox={`0 0 ${qr.size} ${qr.size}`} className="mx-auto h-56 w-56 rounded-xl bg-white" shapeRendering="crispEdges" role="img" aria-label="Pairing QR code">
                    <path d={qr.d} fill="#000" />
                  </svg>
                  <div className="rounded-lg border border-cyan-400/20 p-2">
                    <p className="select-all break-all font-mono text-xs">{url}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Pairing token: <span className="select-all font-mono text-primary">{session.token}</span>
                    </p>
                  </div>
                  {session.addresses.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      Phone can’t connect? Try:
                      {session.addresses.filter((a) => a !== session.address).map((a) => (
                        <Button key={a} variant="outline" size="sm" className="h-6 px-2 font-mono text-xs" onClick={() => void startLink(a)}>{a}</Button>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-end gap-2">
                {session && <Button variant="outline" size="sm" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy URL'}</Button>}
                {linkStatus === 'off' || linkStatus === 'error' ? (
                  <Button size="sm" onClick={() => void startLink()}>Start Server</Button>
                ) : (
                  <Button size="sm" variant="destructive" onClick={() => void stopLink()}>Stop Server</Button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
