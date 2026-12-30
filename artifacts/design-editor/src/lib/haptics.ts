import { loadAppSettings } from '@/lib/appSettings';

type HapticKind = 'light' | 'medium';

interface HapticsPlugin {
  impact?: (options: { style: 'LIGHT' | 'MEDIUM' }) => Promise<void> | void;
}

// Android's WebView ignores navigator.vibrate without the VIBRATE permission; the
// LinkSocket plugin taps the view instead, which needs none.
function viewTap(): (() => Promise<void>) | undefined {
  const link = (window as unknown as { Capacitor?: { Plugins?: { LinkSocket?: { haptic?: () => Promise<void> } } } }).Capacitor?.Plugins?.LinkSocket;
  return link?.haptic ? () => link.haptic!() : undefined;
}

function nativeHaptics(): HapticsPlugin | undefined {
  // Present only when the optional @capacitor/haptics plugin is installed in the
  // native shell; looked up at runtime so the web build needs no extra package.
  return (window as unknown as { Capacitor?: { Plugins?: { Haptics?: HapticsPlugin } } }).Capacitor?.Plugins?.Haptics;
}

/** True when this device can give any kind of haptic feedback. */
export function hapticsSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(nativeHaptics()?.impact || viewTap()) || typeof navigator.vibrate === 'function';
}

/** A short tick, honouring the "Haptic Feedback" preference. Never throws. */
export function haptic(kind: HapticKind = 'light'): void {
  try {
    if (!loadAppSettings().haptics) return;
    const native = nativeHaptics();
    if (native?.impact) {
      void Promise.resolve(native.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' })).catch(() => undefined);
      return;
    }
    const tap = viewTap();
    if (tap) {
      void tap().catch(() => undefined);
      return;
    }
    navigator.vibrate?.(kind === 'medium' ? 30 : 12);
  } catch {
    // Haptics are optional and may be blocked by the platform.
  }
}
