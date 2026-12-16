import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Image, ImageOff, ImagePlus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface PhotoHubProps {
  /** The Photo toolbar button the selector floats above. */
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  hasShapeTarget: boolean;
  hasImageTarget: boolean;
  onImportImages?: () => void;
  onFillWithImage?: () => void;
  onRemoveBackground?: () => void;
  /** `left` opens toward the canvas from the mobile landscape side tool column. */
  placement?: 'top' | 'left';
}

const WIDTH = 248;

/** Compact action selector behind the mobile toolbar's unified Photo button. */
export default function PhotoHub({
  anchorEl, open, onClose, hasShapeTarget, hasImageTarget,
  onImportImages, onFillWithImage, onRemoveBackground,
  placement = 'top',
}: PhotoHubProps) {
  const { toast } = useToast();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchorEl?.contains(target)) onClose();
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && anchorEl && e.target.contains(anchorEl)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onClose);
    };
  }, [open, anchorEl, onClose]);

  if (!open || !anchorEl) return null;
  const rect = anchorEl.getBoundingClientRect();
  const sideways = placement === 'left';
  const left = sideways
    ? Math.max(8, Math.min(rect.left - WIDTH - 10, window.innerWidth - WIDTH - 8))
    : Math.max(8, Math.min(rect.left + rect.width / 2 - WIDTH / 2, window.innerWidth - WIDTH - 8));
  // Sideways: keep the card on screen vertically (roughly 3 rows tall).
  const SIDE_HEIGHT_ESTIMATE = 200;
  const position = sideways
    ? { top: Math.max(8, Math.min(rect.top - 40, window.innerHeight - SIDE_HEIGHT_ESTIMATE - 8)), maxHeight: window.innerHeight - 16, overflowY: 'auto' as const }
    : { bottom: window.innerHeight - rect.top + 10 };

  const actions = [
    {
      id: 'import', label: 'Import Image', hint: 'Add photos to the canvas', icon: ImagePlus,
      ready: true, run: onImportImages, need: '',
    },
    {
      id: 'fill', label: 'Fill Shape', icon: Image,
      hint: hasShapeTarget ? 'Fill Img: place a photo inside it' : 'Select a shape first',
      ready: hasShapeTarget, run: onFillWithImage, need: 'Select a shape or text, then choose Fill Shape.',
    },
    {
      id: 'remove-bg', label: 'Background Remover', icon: ImageOff,
      hint: hasImageTarget ? 'Works fully offline' : 'Select an image first',
      ready: hasImageTarget, run: onRemoveBackground, need: 'Select an image, then choose Background Remover.',
    },
  ];

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Photo actions"
      data-testid="photo-hub"
      className="fixed z-[10000] flex flex-col gap-1 rounded-2xl border p-1.5 select-none"
      style={{
        left,
        ...position,
        width: WIDTH,
        background: '#11141A',
        borderColor: 'rgba(0,245,255,0.3)',
        boxShadow: '0 8px 28px rgba(0,0,0,0.6), 0 0 18px rgba(0,245,255,0.1)',
        touchAction: 'manipulation',
      }}
    >
      {actions.map(({ id, label, hint, icon: Icon, ready, run, need }) => (
        <button
          key={id}
          type="button"
          role="menuitem"
          aria-disabled={!ready}
          data-testid={`photo-hub-${id}`}
          onClick={() => {
            // Stays synchronous so the file picker keeps the user gesture.
            onClose();
            if (ready) run?.();
            else toast({ title: label, description: need });
          }}
          className={`flex items-center gap-3 rounded-xl bg-[#0d1117] px-3 py-2.5 text-left ${ready ? '' : 'opacity-50'}`}
        >
          <Icon size={18} className="shrink-0" style={{ color: '#00F5FF' }} />
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-foreground">{label}</span>
            <span className="block truncate text-[10px] text-muted-foreground">{hint}</span>
          </span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
