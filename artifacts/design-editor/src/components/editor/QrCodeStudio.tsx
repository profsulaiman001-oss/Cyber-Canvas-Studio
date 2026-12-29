import { useEffect, useRef, useState, type ReactNode } from 'react';
import { QrCode, X } from 'lucide-react';
import { Sheet, SheetTitle } from '@/components/ui/sheet';
import { useEditor } from '@/store/editorStore';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useDock } from '@/components/layout/DockContext';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import { placeCode, type CodeObject } from '@/lib/addCodeLayer';
import { buildCode, DEFAULT_SPEC, type CodeGeometry, type CodeSpec } from '@/lib/codeGen';

const SURFACE = '#0d1117';
const field = 'w-full rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 text-sm outline-none focus:border-primary/60';

function Tabs<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1">
      {options.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={`min-w-0 flex-1 whitespace-nowrap rounded-lg border px-1.5 py-1.5 text-[11px] font-medium ${value === id ? 'border-primary/60 bg-primary/10 text-primary' : 'border-white/10 text-muted-foreground'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, readout, children }: { label: string; readout?: string | number; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex justify-between text-[10px] text-muted-foreground">
        {label}
        {readout !== undefined && <span className="font-mono text-primary">{readout}</span>}
      </span>
      {children}
    </label>
  );
}

export default function QrCodeStudio({ controller }: { controller: CanvasController }) {
  const { state, dispatch } = useEditor();
  const { docked, container } = useDock();
  const inDock = docked && !!container;
  const open = state.activePanel === 'qrCode';
  const selected = controller.selectedObject as CodeObject | null;
  const target = selected?._spxCode ? selected : null;
  const [spec, setSpec] = useState<CodeSpec>(DEFAULT_SPEC);
  const set = (patch: Partial<CodeSpec>) => setSpec((s) => ({ ...s, ...patch }));

  // Load the selected code for editing. Keyed on the object, so undo/redo refreshes too.
  useEffect(() => {
    if (open && target?._spxCode) setSpec({ ...DEFAULT_SPEC, ...target._spxCode });
  }, [open, target]);

  // Double-clicking (double-tapping) a code layer reopens the studio.
  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const panelRef = useRef(state.activePanel);
  panelRef.current = state.activePanel;
  const canvas = controller.getCanvas();
  useEffect(() => {
    if (!canvas) return;
    return canvas.on('mouse:dblclick', (e) => {
      if ((e.target as CodeObject | undefined)?._spxCode && panelRef.current !== 'qrCode') {
        dispatch({ type: 'TOGGLE_PANEL', payload: 'qrCode' });
      }
    });
  }, [canvas, dispatch]);

  let geo: CodeGeometry | null = null;
  let error = '';
  if (open) {
    try { geo = buildCode(spec); } catch (e) { error = (e as Error).message; }
  }
  const luminance = (hex: string) =>
    [1, 3, 5].reduce((sum, i, k) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][k], 0);
  const lowContrast = !spec.transparent && luminance(spec.bg) - luminance(spec.fg) < 100;

  const apply = (existing: CodeObject | null) => {
    placeCode(controllerRef.current, spec, existing);
    if (!inDock) dispatch({ type: 'CLOSE_PANEL' });
  };

  const color = (key: 'fg' | 'bg', label: string) => (
    <Row label={label} readout={spec[key].toUpperCase()}>
      <input type="color" value={spec[key]} onChange={(e) => set({ [key]: e.target.value })}
        disabled={key === 'bg' && spec.transparent} className="h-8 w-full cursor-pointer bg-transparent disabled:opacity-30" />
    </Row>
  );
  const toggle = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label className="flex items-center justify-between text-[11px] text-muted-foreground">
      {label}
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
    </label>
  );
  const text = (key: 'url' | 'phone' | 'message' | 'email' | 'value', label: string, placeholder: string, mode?: 'tel' | 'email' | 'numeric') => (
    <Row label={label}>
      <input value={spec[key]} onChange={(e) => set({ [key]: e.target.value })} placeholder={placeholder}
        inputMode={mode} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
    </Row>
  );

  return (
    <Sheet open={open} onOpenChange={(o) => !o && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="rounded-t-2xl p-0"
        showCloseButton={false}
        data-testid="qr-code-studio"
        style={{
          background: SURFACE, border: '1px solid rgba(0,245,255,0.25)',
          ...(inDock ? {} : { maxHeight: '80vh', overflowY: 'auto' }),
        }}
      >
        <div className="sticky top-0 z-10 space-y-2 border-b border-white/[0.06] px-4 pb-3 pt-3" style={{ background: SURFACE }}>
          <div className="flex items-center justify-between">
            <SheetTitle className="flex items-center gap-2 text-xs font-semibold text-primary">
              <QrCode size={14} />QR Code
            </SheetTitle>
            <button type="button" aria-label="Close QR Code" onClick={() => dispatch({ type: 'CLOSE_PANEL' })}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-muted-foreground">
              <X size={16} />
            </button>
          </div>
          <Tabs value={spec.kind} onChange={(kind) => set({ kind })} options={[['qr', 'QR'], ['barcode', 'Barcode']]} />
          {/* Checkerboard so a transparent background is visible as such. */}
          <div className="flex h-36 items-center justify-center rounded-lg border border-primary/20 p-2"
            style={{ background: 'repeating-conic-gradient(#cbd5e1 0 25%, #f1f5f9 0 50%) 0 0 / 16px 16px' }}>
            {geo ? (
              <svg viewBox={`0 0 ${geo.width} ${geo.height}`} className="h-full w-full" role="img" aria-label="Code preview">
                {!spec.transparent && <rect width={geo.width} height={geo.height} fill={spec.bg} />}
                <path d={geo.path} fill={spec.fg} />
                {geo.text && (
                  <text x={geo.text.x} y={geo.text.y} dominantBaseline="hanging" textAnchor="middle"
                    fontFamily="monospace" fontSize={geo.text.size} fill={spec.fg}>{geo.text.value}</text>
                )}
              </svg>
            ) : (
              <p className="rounded-md bg-[#0d1117] px-3 py-2 text-center text-[11px] text-primary">{error}</p>
            )}
          </div>
          {geo && lowContrast && <p className="text-[10px] text-amber-400">Low contrast: use a darker foreground so it scans.</p>}
        </div>

        <div className="space-y-3 px-4 py-3" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
          {spec.kind === 'qr' ? (
            <>
              <Tabs value={spec.dataType} onChange={(dataType) => set({ dataType })}
                options={[['url', 'URL / Text'], ['whatsapp', 'WhatsApp'], ['phone', 'Phone'], ['email', 'Email']]} />
              {spec.dataType === 'url' && text('url', 'URL or text', 'https://example.com')}
              {(spec.dataType === 'phone' || spec.dataType === 'whatsapp') && text('phone', 'Phone with country code', '+1 555 123 4567', 'tel')}
              {spec.dataType === 'whatsapp' && text('message', 'Message', 'Hello!')}
              {spec.dataType === 'email' && text('email', 'Email address', 'name@example.com', 'email')}
              <Row label="Quiet zone" readout={spec.margin}>
                <input type="range" min={0} max={8} value={spec.margin} onChange={(e) => set({ margin: +e.target.value })} className="w-full accent-cyan-400" />
              </Row>
              <Row label="Error correction">
                <Tabs value={spec.level} onChange={(level) => set({ level })} options={[['L', 'L'], ['M', 'M'], ['Q', 'Q'], ['H', 'H']]} />
              </Row>
              <Row label="Module style">
                <Tabs value={spec.rounded ? 'round' : 'square'} onChange={(v) => set({ rounded: v === 'round' })} options={[['square', 'Square'], ['round', 'Rounded']]} />
              </Row>
            </>
          ) : (
            <>
              <Tabs value={spec.format} onChange={(format) => set({ format })} options={[['CODE128', 'CODE128'], ['EAN13', 'EAN-13']]} />
              {spec.format === 'EAN13'
                ? text('value', 'Digits (12, or 13 with check digit)', '590123412345', 'numeric')
                : text('value', 'Value', 'ABC-12345')}
              <Row label="Bar height" readout={`${spec.barHeight}px`}>
                <input type="range" min={30} max={200} value={spec.barHeight} onChange={(e) => set({ barHeight: +e.target.value })} className="w-full accent-cyan-400" />
              </Row>
              {toggle('Show text', spec.showText, (showText) => set({ showText }))}
            </>
          )}
          <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
            {color('fg', 'Foreground')}
            {color('bg', 'Background')}
          </div>
          {toggle('Transparent background', spec.transparent, (transparent) => set({ transparent }))}
          <div className="flex gap-2">
            <button type="button" disabled={!geo} onClick={() => apply(target)}
              className="flex-1 rounded-lg bg-primary py-2.5 text-xs font-semibold text-primary-foreground disabled:opacity-40">
              {target ? 'Apply' : 'Insert'}
            </button>
            {target && (
              <button type="button" disabled={!geo} onClick={() => apply(null)}
                className="rounded-lg border border-primary/40 px-3 text-xs font-medium text-primary disabled:opacity-40">
                Insert new
              </button>
            )}
          </div>
        </div>
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
