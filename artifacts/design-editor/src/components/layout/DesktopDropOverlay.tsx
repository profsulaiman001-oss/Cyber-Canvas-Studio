import { FileArchive, ImagePlus, Layers, Type } from 'lucide-react';
import type { DragIntent } from '@/hooks/useDesktopFileDrop';

const CYAN = '#00F5FF';

const COPY: Record<DragIntent, { label: string; Icon: typeof ImagePlus }> = {
  images: { label: 'Drop images to add to canvas', Icon: ImagePlus },
  fonts: { label: 'Drop fonts to install', Icon: Type },
  spx: { label: 'Drop .spx to open project', Icon: FileArchive },
  mixed: { label: 'Drop files to import', Icon: Layers },
};

/**
 * Desktop-only dark-glass drop feedback. It never takes pointer events, so it
 * cannot cause dragenter/dragleave flicker and never blocks the editor beneath.
 * Mounted by DesignEditor only when the desktop layout is active.
 */
export default function DesktopDropOverlay({ intent }: { intent: DragIntent | null }) {
  if (!intent) return null;
  const { label, Icon } = COPY[intent];
  return (
    <div
      aria-hidden="true"
      data-testid="desktop-drop-overlay"
      className="animate-in fade-in duration-100"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        pointerEvents: 'none',
        padding: 12,
        background: 'rgba(8, 10, 14, 0.62)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: `2px dashed ${CYAN}`,
          borderRadius: 14,
          boxShadow: `inset 0 0 40px rgba(0, 245, 255, 0.10)`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 20px',
            borderRadius: 12,
            background: 'rgba(13, 17, 23, 0.82)',
            border: '1px solid rgba(0, 245, 255, 0.35)',
            color: CYAN,
            fontSize: 15,
            fontWeight: 600,
            letterSpacing: 0.2,
          }}
        >
          <Icon size={20} color={CYAN} />
          <span>{label}</span>
        </div>
      </div>
    </div>
  );
}
