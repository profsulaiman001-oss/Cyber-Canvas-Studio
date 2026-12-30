import { useEffect, useRef } from 'react';

interface Props {
  onResult: (text: string) => void;
  onError: (message: string) => void;
  /** Replaces the handoff filter: return true to stop scanning. */
  accept?: (text: string) => boolean;
}

/** Live camera QR reader. jsQR runs on the device; no network or Play Services. */
export default function QrScanner({ onResult, onError, accept }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onResult, onError, accept });
  callbacks.current = { onResult, onError, accept };

  useEffect(() => {
    let last = '';
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const canvas = document.createElement('canvas');

    (async () => {
      try {
        const [{ default: jsQR }, media] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }),
        ]);
        stream = media;
        const video = videoRef.current;
        if (stopped || !video) { media.getTracks().forEach((track) => track.stop()); return; }
        video.srcObject = media;
        await video.play();
        const scan = () => {
          if (stopped) return;
          const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight, 1));
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx && canvas.width && canvas.height) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
            const custom = callbacks.current.accept;
            if (custom) {
              // Judge each new code once, so a wrong one raises a single toast.
              if (code?.data && code.data !== last) { last = code.data; if (custom(code.data)) return; }
            } else if (code?.data.startsWith('spiexel-handoff://')) { callbacks.current.onResult(code.data); return; }
          }
          timer = window.setTimeout(scan, 160);
        };
        scan();
      } catch {
        if (!stopped) callbacks.current.onError('Camera unavailable. Type the address shown on your PC instead.');
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <video
      ref={videoRef}
      muted
      playsInline
      className="aspect-square max-h-[42vh] w-full rounded-2xl bg-black object-cover ring-1 ring-cyan-400/40"
    />
  );
}
