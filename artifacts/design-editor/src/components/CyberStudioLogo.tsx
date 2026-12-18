/**
 * Spiexel brand mark — the official Spiexel "S" app icon.
 *
 * Renders the exact same asset used for the Electron window title bar /
 * taskbar (build/icon.*), the favicon and the PWA icons: public/icon.png.
 * BASE_URL is "/" (or BASE_PATH) on the web and "./" in Electron / Capacitor
 * builds, so the file resolves offline in every target.
 */
const ICON_URL = `${import.meta.env.BASE_URL}icon.png`;

/** Scalable icon — use at any size (same `size` contract as before) */
export function CsLogoMark({
  size = 28,
}: {
  size?: number;
  /** Kept for backwards compatibility; the official icon has fixed colors. */
  color?: string;
}) {
  return (
    <img
      src={ICON_URL}
      width={size}
      height={size}
      alt="Spiexel"
      draggable={false}
      decoding="async"
      className="shrink-0 rounded-sm object-contain select-none"
      style={{ width: size, height: size, display: 'block' }}
    />
  );
}

/** App icon badge: mark inside a rounded dark tile */
export function CsIconBadge({
  tileSize = 28,
  color = '#00F5FF',
}: {
  tileSize?: number;
  color?: string;
}) {
  const r = Math.round(tileSize * 0.28);
  return (
    <div
      style={{
        width: tileSize,
        height: tileSize,
        borderRadius: r,
        background: '#11141A',
        border: `1px solid ${color}40`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <CsLogoMark size={Math.round(tileSize * 0.7)} color={color} />
    </div>
  );
}

/** Full header lockup: icon badge + wordmark */
export function SpiexelWordmark({
  color = '#00F5FF',
}: {
  color?: string;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <CsIconBadge tileSize={30} color={color} />
      <span
        style={{
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: '0.18em',
          color: '#E4E8EF',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        SPIEXEL
      </span>
    </div>
  );
}
