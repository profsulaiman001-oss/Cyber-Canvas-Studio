import type { PageMeta } from '@/store/editorStore';

interface PageThumbProps {
  page: PageMeta;
  index: number;
  /** Design aspect ratio (width / height). */
  aspect: number;
  height: number;
  active: boolean;
}

const ACCENT = '#00F5FF';

/** Live page preview with its number badge. Falls back to a plain card until a thumbnail exists. */
export default function PageThumb({ page, index, aspect, height, active }: PageThumbProps) {
  const width = Math.max(24, Math.min(height * 2, Math.round(height * aspect)));
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-md"
      style={{
        width,
        height,
        background: '#ffffff',
        border: `2px solid ${active ? ACCENT : 'rgba(255,255,255,0.12)'}`,
        boxShadow: active ? '0 0 10px rgba(0,245,255,0.35)' : 'none',
      }}
    >
      {page.thumbnailUrl ? (
        <img src={page.thumbnailUrl} alt="" draggable={false} className="h-full w-full object-contain" />
      ) : null}
      <span
        className="absolute left-0.5 top-0.5 rounded px-1 text-[9px] font-semibold leading-[14px]"
        style={{ background: 'rgba(13,17,23,0.82)', color: active ? ACCENT : '#cbd5e1' }}
      >
        {index + 1}
      </span>
    </div>
  );
}
