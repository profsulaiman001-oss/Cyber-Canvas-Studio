import { useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefCallback } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Folder,
  FolderOpen,
  GripVertical,
  Layers2,
  Lock,
  MoreHorizontal,
  Pencil,
  Target,
  Trash2,
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import type { LayerBlendMode, LayerExportFormat, LayerLockMode, LayerTag, ObjectMeta } from '@/hooks/useFabricCanvas';

const TAG_COLORS: Record<LayerTag, string> = {
  red: '#FF4D6D',
  cyan: '#00F5FF',
  yellow: '#FFD166',
  green: '#34D399',
  purple: '#A78BFA',
};

const TAG_LABELS: Record<LayerTag, string> = {
  red: 'Red',
  cyan: 'Cyan',
  yellow: 'Yellow',
  green: 'Green',
  purple: 'Purple',
};

export type LayerZOrderAction = 'front' | 'back' | 'forward' | 'backward';

export interface LayerCardProps {
  obj: ObjectMeta;
  lockMode: LayerLockMode;
  blendMode: LayerBlendMode;
  depth: number;
  /** Depth of the next visible row (-1 if none); drives the tree guide lines. */
  nextDepth?: number;
  selected: boolean;
  selectedCount: number;
  solo: boolean;
  collapsed: boolean;
  dropTarget: boolean;
  dragging: boolean;
  editing: boolean;
  editingValue: string;
  cardRef: RefCallback<HTMLDivElement>;
  onSelect: () => void;
  onDragStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onSelectChecked: (checked: boolean) => void;
  onToggleVisibility: () => void;
  onLockModeChange: (mode: LayerLockMode) => void;
  onBlendModeChange: (mode: LayerBlendMode) => void;
  onExport: (format: LayerExportFormat) => void;
  onToggleSolo: () => void;
  onToggleCollapse: () => void;
  onTagChange: (tag?: LayerTag) => void;
  onZOrder: (action: LayerZOrderAction) => void;
  onStartRename: () => void;
  onEditingValueChange: (value: string) => void;
  onFinishRename: () => void;
  onCancelRename: () => void;
  onTargetSelect: () => void;
  onDuplicate: () => void;
  onGroup: () => void;
  onDelete: () => void;
}

function LayerThumb({
  type,
  fill,
  stroke,
  opacity,
  imgSrc,
  thumbnailSrc,
  collapsed = false,
  childCount = 0,
}: {
  collapsed?: boolean;
  childCount?: number;
  type: string;
  fill?: string;
  stroke?: string;
  opacity?: number;
  imgSrc?: string;
  thumbnailSrc?: string;
}) {
  const thumbColor = fill || stroke || '#9CA3AF';
  const frameClass = 'relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg';
  const surface = {
    background: '#0B1115',
    boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.07)',
  };

  if (thumbnailSrc || imgSrc) {
    return (
      <div
        className={frameClass}
        style={{
          background: 'repeating-conic-gradient(#1a222b 0% 25%, #11181f 0% 50%) 50% / 8px 8px',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)',
        }}
      >
        <img
          src={thumbnailSrc || imgSrc}
          alt=""
          draggable={false}
          className="h-full w-full object-contain p-0.5"
          style={{ opacity: thumbnailSrc ? 1 : opacity ?? 1 }}
        />
      </div>
    );
  }

  if (type === 'group') {
    const FolderIcon = collapsed ? Folder : FolderOpen;
    return (
      <div
        className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
        style={{
          background: 'linear-gradient(145deg, rgba(0,245,255,0.16), rgba(0,245,255,0.04))',
          boxShadow: collapsed
            ? 'inset 0 0 0 1px rgba(0,245,255,0.32)'
            : 'inset 0 0 0 1px rgba(0,245,255,0.38), 0 0 10px rgba(0,245,255,0.14)',
          color: '#00F5FF',
        }}
        data-testid="layer-folder-badge"
      >
        <FolderIcon size={20} style={{ filter: 'drop-shadow(0 0 4px rgba(0,245,255,0.5))' }} />
        <span
          className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none"
          style={{ background: '#00F5FF', color: '#0B1115', border: '1.5px solid #0d1117' }}
          aria-label={`${childCount} items`}
        >
          {childCount}
        </span>
      </div>
    );
  }

  if (type === 'circle') {
    return (
      <div className={frameClass} style={surface}>
        <div className="h-6 w-6 rounded-full" style={{ background: thumbColor, opacity: opacity ?? 1 }} />
      </div>
    );
  }

  if (type === 'triangle') {
    return (
      <div className={frameClass} style={surface}>
        <div
          style={{
            width: 0,
            height: 0,
            borderLeft: '11px solid transparent',
            borderRight: '11px solid transparent',
            borderBottom: `24px solid ${thumbColor}`,
            opacity: opacity ?? 1,
          }}
        />
      </div>
    );
  }

  if (type === 'i-text' || type === 'text' || type === 'textbox') {
    return (
      <div className={frameClass} style={surface}>
        <span style={{ color: thumbColor, fontSize: 21, fontWeight: 700, lineHeight: 1, opacity: opacity ?? 1 }}>T</span>
      </div>
    );
  }

  if (type === 'line' || type === 'path') {
    return (
      <div className={frameClass} style={surface}>
        <div className="h-1 w-7 rounded-full" style={{ background: thumbColor, opacity: opacity ?? 1 }} />
      </div>
    );
  }

  return (
    <div className={`${frameClass} p-1.5`} style={surface}>
      <div className="h-full w-full rounded-md" style={{ background: thumbColor, opacity: opacity ?? 1 }} />
    </div>
  );
}

function ColorTagSelector({
  name,
  value,
  onChange,
}: {
  name: string;
  value?: LayerTag;
  onChange: (tag?: LayerTag) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <button
        type="button"
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#0B1115] px-2 text-[10px] font-medium text-slate-300 transition-colors hover:border-primary/25 hover:text-primary"
        onClick={() => setOpen((current) => !current)}
        aria-label={`Color tag for ${name}`}
        aria-expanded={open}
        title="Color tag"
      >
        <span className="h-2.5 w-2.5 rounded-full border border-white/30" style={{ background: value ? TAG_COLORS[value] : 'transparent' }} />
        Tag
      </button>
      {open && (
        <div className="flex items-center gap-0.5" aria-label="Choose layer color tag">
          {(Object.keys(TAG_COLORS) as LayerTag[]).map((tag) => (
            <button
              key={tag}
              type="button"
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-white/10 ${value === tag ? 'bg-white/10' : ''}`}
              onClick={() => {
                onChange(tag);
                setOpen(false);
              }}
              aria-label={`Set ${TAG_LABELS[tag]} tag`}
              title={TAG_LABELS[tag]}
            >
              <span className="h-3 w-3 rounded-full" style={{ background: TAG_COLORS[tag] }} />
            </button>
          ))}
          {value && (
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[10px] text-slate-400 hover:bg-white/10 hover:text-white"
              onClick={() => {
                onChange(undefined);
                setOpen(false);
              }}
              aria-label="Clear color tag"
              title="Clear tag"
            >
              ×
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ShelfButton({
  label,
  onClick,
  children,
  disabled = false,
  destructive = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-white/[0.06] bg-[#0B1115] px-1 py-1.5 text-[9px] font-medium leading-tight transition-colors hover:border-primary/25 hover:bg-primary/[0.07] disabled:cursor-not-allowed disabled:opacity-35 ${
        destructive ? 'text-rose-300 hover:border-rose-300/25 hover:bg-rose-300/[0.07]' : 'text-slate-300 hover:text-primary'
      }`}
    >
      {children}
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

export default function LayerCard({
  obj,
  lockMode,
  blendMode,
  depth,
  nextDepth = -1,
  selected,
  selectedCount,
  solo,
  collapsed,
  dropTarget,
  dragging,
  editing,
  editingValue,
  cardRef,
  onSelect,
  onDragStart,
  onSelectChecked,
  onToggleVisibility,
  onLockModeChange,
  onBlendModeChange,
  onExport,
  onToggleSolo,
  onToggleCollapse,
  onTagChange,
  onZOrder,
  onStartRename,
  onEditingValueChange,
  onFinishRename,
  onCancelRename,
  onTargetSelect,
  onDuplicate,
  onGroup,
  onDelete,
}: LayerCardProps) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const isGroup = obj.type === 'group';
  const isText = obj.type === 'textbox' || obj.type === 'i-text' || obj.type === 'text';
  const childCount = obj.children?.length || 0;
  const effectiveDepth = Math.min(depth, 4);
  const guideColor = 'rgba(0,245,255,0.22)';
  const isShape = ['rect', 'circle', 'ellipse', 'triangle', 'polygon', 'polyline'].includes(obj.type);
  const typeLabel = isGroup
    ? 'GROUP'
    : isText
      ? 'TEXT'
      : isShape
        ? 'SHAPE'
        : obj.type.toUpperCase();
  const isLocked = lockMode !== 'unlocked';
  const accentColor = obj.tag ? TAG_COLORS[obj.tag] : '#00F5FF';
  const showAccent = Boolean(obj.tag) || selected || isGroup;

  return (
    <div
      ref={cardRef}
      onClick={onSelect}
      className="relative mb-1.5 rounded-xl py-1.5 pl-2.5 pr-1.5 transition-[background-color,border-color,box-shadow,opacity] duration-200"
      style={{
        marginLeft: effectiveDepth * 16,
        background: selected
          ? 'linear-gradient(90deg, rgba(0,245,255,0.075), rgba(0,245,255,0.03) 70%)'
          : isGroup
            ? 'linear-gradient(135deg, rgba(0,245,255,0.06), #10171E 60%)'
            : depth > 0
              ? '#0E141A'
              : '#10171E',
        border: selected
          ? '1px solid rgba(0,245,255,0.50)'
          : isGroup
            ? '1px solid rgba(0,245,255,0.20)'
            : '1px solid rgba(255,255,255,0.06)',
        boxShadow: dropTarget && dragging
          ? '0 0 0 1px rgba(0,245,255,0.55), inset 0 2px 0 rgba(0,245,255,0.75)'
          : selected
            ? '0 0 0 1px rgba(0,245,255,0.06), 0 0 14px rgba(0,245,255,0.12)'
            : '0 1px 4px rgba(0,0,0,0.18)',
        opacity: dragging ? 0.68 : obj.visible ? 1 : 0.56,
      }}
      data-testid={`layer-item-${obj.id}`}
    >
      {showAccent && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full"
          style={{
            background: accentColor,
            opacity: isGroup && collapsed && !selected && !obj.tag ? 0.5 : 1,
            boxShadow: `0 0 8px ${accentColor}80`,
          }}
        />
      )}
      {/* Tree guide lines: one vertical rail per ancestor folder, with an elbow into this row. */}
      {Array.from({ length: effectiveDepth }, (_, i) => i + 1).map((level) => {
        const x = -(effectiveDepth - level + 1) * 16 + 8;
        const isOwnLevel = level === effectiveDepth;
        const continues = nextDepth >= level;
        return (
          <span key={level} aria-hidden="true" className="pointer-events-none" data-testid={`layer-guide-${obj.id}-${level}`}>
            <span
              className="absolute"
              style={{
                left: x - 1,
                width: 2,
                top: -8,
                bottom: continues ? -8 : isOwnLevel ? '50%' : 0,
                background: guideColor,
                borderRadius: 1,
              }}
            />
            {isOwnLevel && (
              <span
                className="absolute"
                style={{ left: x, width: 8, top: 'calc(50% - 1px)', height: 2, background: guideColor, borderRadius: 1 }}
              />
            )}
          </span>
        );
      })}

      <div className="flex min-w-0 items-center gap-1.5">
        {isGroup && (
          <button
            type="button"
            className="-ml-1 flex h-8 w-6 shrink-0 items-center justify-center rounded-md text-primary transition-colors hover:bg-primary/10"
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapse();
            }}
            aria-label={collapsed ? `Expand ${obj.name}` : `Collapse ${obj.name}`}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand group' : 'Collapse group'}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
          </button>
        )}
        <div
          onPointerDown={onDragStart}
          className="-ml-1 flex h-9 w-5 shrink-0 cursor-grab items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.05] hover:text-primary active:cursor-grabbing"
          style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
          title={`Drag ${obj.name} to reorder or organize`}
          aria-label={`Drag ${obj.name} to reorder or organize`}
        >
          <GripVertical size={15} />
        </div>

        <LayerThumb
          type={obj.type}
          fill={obj.fill}
          stroke={obj.stroke}
          opacity={obj.opacity}
          imgSrc={obj.imgSrc}
          thumbnailSrc={obj.thumbnailSrc}
          collapsed={collapsed}
          childCount={childCount}
        />

        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              autoFocus
              value={editingValue}
              onChange={(event) => onEditingValueChange(event.target.value)}
              onBlur={onFinishRename}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                  event.preventDefault();
                  onCancelRename();
                }
              }}
              className="h-7 w-full rounded-md border border-primary/40 bg-[#0B1115] px-2 text-[13px] font-semibold text-slate-100 outline-none focus:ring-1 focus:ring-primary/40"
              aria-label={`Rename ${obj.name}`}
            />
          ) : (
            <p
              className="cursor-text truncate text-[13px] font-medium leading-5 text-slate-100"
              title={obj.name}
              onDoubleClick={(event) => {
                event.stopPropagation();
                onStartRename();
              }}
            >
              {obj.name}
            </p>
          )}
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <span
              className="shrink-0 rounded-full border border-primary/20 bg-primary/[0.07] px-1.5 py-[1px] text-[8px] font-semibold uppercase leading-[12px] tracking-[0.1em] text-primary/90"
              title={obj.type}
            >
              {typeLabel}
            </span>
            {isGroup && (
              <span className="truncate text-[9px] uppercase tracking-wide text-slate-500">
                {childCount} {childCount === 1 ? 'item' : 'items'}
              </span>
            )}
            {isLocked && (
              <span
                className="flex shrink-0 items-center text-slate-400"
                title={lockMode === 'full' ? 'Fully locked' : 'Movement locked'}
                aria-label={lockMode === 'full' ? 'Layer fully locked' : 'Layer movement locked'}
                data-testid={`layer-lock-indicator-${obj.id}`}
              >
                <Lock size={10} />
              </span>
            )}
            {obj.tag && (
              <span
                className="h-2 w-2 shrink-0 rounded-full ring-1 ring-white/20"
                style={{ background: TAG_COLORS[obj.tag] }}
                title={`${TAG_LABELS[obj.tag]} layer tag`}
              />
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5" onClick={(event) => event.stopPropagation()}>
          <span className="flex h-8 w-6 items-center justify-center">
            <Checkbox
              checked={selected}
              onCheckedChange={(checked) => onSelectChecked(checked === true)}
              aria-label={`Select ${obj.name}`}
              className="relative h-4 w-4 rounded-[5px] border-white/25 bg-[#0B1115] shadow-none after:absolute after:-inset-2 after:content-[''] data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-[#0B1115] data-[state=checked]:shadow-[0_0_8px_rgba(0,245,255,0.45)]"
              data-testid={`layer-select-${obj.id}`}
            />
          </span>
          <button
            type="button"
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.06] ${obj.visible ? 'text-slate-300 hover:text-primary' : 'text-slate-600'}`}
            onClick={onToggleVisibility}
            aria-label={obj.visible ? `Hide ${obj.name}` : `Show ${obj.name}`}
            title={obj.visible ? 'Hide layer' : 'Show layer'}
          >
            {obj.visible ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
          <button
            type="button"
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-primary/10 ${actionsOpen ? 'bg-primary/10 text-primary' : 'text-slate-400 hover:text-primary'}`}
            onClick={() => setActionsOpen((open) => !open)}
            aria-label={actionsOpen ? `Hide actions for ${obj.name}` : `More actions for ${obj.name}`}
            aria-expanded={actionsOpen}
            aria-controls={`layer-actions-${obj.id}`}
            title="More actions"
            data-testid={`layer-more-${obj.id}`}
          >
            <MoreHorizontal size={17} />
          </button>
        </div>
      </div>

      <div
        id={`layer-actions-${obj.id}`}
        aria-hidden={!actionsOpen}
        className={`overflow-hidden pr-1 transition-[max-height,opacity,margin] duration-200 ease-out ${
          actionsOpen ? 'mt-2 max-h-[440px] opacity-100' : 'pointer-events-none mt-0 max-h-0 opacity-0'
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[#0B1115]/80 p-2">
          <div className="grid grid-cols-4 gap-1" aria-label="Layer order controls">
            <ShelfButton label="Bring to Front" onClick={() => onZOrder('front')}>
              <ChevronsUp size={14} />
            </ShelfButton>
            <ShelfButton label="Step Up" onClick={() => onZOrder('forward')}>
              <ArrowUp size={14} />
            </ShelfButton>
            <ShelfButton label="Step Down" onClick={() => onZOrder('backward')}>
              <ArrowDown size={14} />
            </ShelfButton>
            <ShelfButton label="Send to Back" onClick={() => onZOrder('back')}>
              <ChevronsDown size={14} />
            </ShelfButton>
          </div>

          <div className="grid grid-cols-5 gap-1" aria-label="Layer actions">
            <ShelfButton label="Rename" onClick={onStartRename}>
              <Pencil size={14} />
            </ShelfButton>
            <ShelfButton label="Target / Select" onClick={onTargetSelect}>
              <Target size={14} />
            </ShelfButton>
            <ShelfButton label="Duplicate" onClick={onDuplicate}>
              <Copy size={14} />
            </ShelfButton>
            <ShelfButton label="Group" onClick={onGroup} disabled={selectedCount < 2}>
              <Layers2 size={14} />
            </ShelfButton>
            <ShelfButton label="Delete" onClick={onDelete} destructive>
              <Trash2 size={14} />
            </ShelfButton>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2">
            <label className="flex min-w-0 flex-col gap-1 text-[9px] font-medium text-slate-400">
              Lock mode
              <select
                value={lockMode}
                onChange={(event) => onLockModeChange(event.target.value as LayerLockMode)}
                className="h-8 min-w-0 rounded-md border border-white/[0.08] bg-[#10171E] px-2 text-[10px] text-slate-100 outline-none focus:border-primary/50"
                aria-label={`Lock mode for ${obj.name}`}
              >
                <option value="unlocked">Unlocked</option>
                <option value="movement">Movement lock</option>
                <option value="full">Full lock</option>
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-[9px] font-medium text-slate-400">
              Blend mode
              <select
                value={blendMode}
                onChange={(event) => onBlendModeChange(event.target.value as LayerBlendMode)}
                className="h-8 min-w-0 rounded-md border border-white/[0.08] bg-[#10171E] px-2 text-[10px] text-slate-100 outline-none focus:border-primary/50"
                aria-label={`Blend mode for ${obj.name}`}
              >
                <option value="source-over">Normal</option>
                <option value="multiply">Multiply</option>
                <option value="screen">Screen</option>
                <option value="overlay">Overlay</option>
                <option value="darken">Darken</option>
                <option value="lighten">Lighten</option>
                <option value="color-dodge">Color Dodge</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1" aria-label="Export this layer">
            <ShelfButton label="Export PNG" onClick={() => onExport('png')}>
              <Download size={14} />
            </ShelfButton>
            <ShelfButton label="Export SVG" onClick={() => onExport('svg')}>
              <FileCode2 size={14} />
            </ShelfButton>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.06] pt-2">
            <button
              type="button"
              className={`flex h-7 items-center gap-1.5 rounded-lg px-2 text-[10px] transition-colors hover:bg-white/[0.06] ${
                solo ? 'text-primary' : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={onToggleSolo}
              aria-label={solo ? `Exit solo mode for ${obj.name}` : `Solo ${obj.name}`}
              title={solo ? 'Exit solo mode' : 'Solo layer'}
              data-testid={`layer-solo-${obj.id}`}
            >
              <Target size={13} />
              {solo ? 'Exit Solo' : 'Solo'}
            </button>
            <ColorTagSelector name={obj.name} value={obj.tag} onChange={onTagChange} />
          </div>
        </div>
      </div>
    </div>
  );
}