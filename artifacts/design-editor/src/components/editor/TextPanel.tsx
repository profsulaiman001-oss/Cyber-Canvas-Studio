import { useState, useEffect, useCallback, useRef } from 'react';
import { Sheet, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { AlignLeft, AlignCenter, AlignRight, AlignJustify, Bold, Italic, Underline, Plus, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useEditor } from '@/store/editorStore';
import { CanvasController } from '@/hooks/useFabricCanvas';
import { IText, Textbox } from 'fabric';
import { Type } from 'lucide-react';
import { ResponsiveDrawerWrapper } from './ResponsiveDrawerWrapper';
import ColorPicker from './ColorPicker';
import FontPicker, { SYSTEM_FONTS } from './FontPicker';
import FontUploader from './FontUploader';
import { formatRgba, parseColor } from './colorUtils';
import {
  applyCharacterRangeStyle,
  getCharacterCount,
  getCharacterTextRange,
  getCharacterRangeStyleState,
} from '@/lib/characterStyles';
import type { CanvasTextProperties, CharacterStylePatch } from '@/types/canvas';

interface TextPanelProps { controller: CanvasController }

const DEFAULT_TEXT_FILL = '#00F5FF';
const DEFAULT_NEW_TEXT_FILL = '#1A1A1A';

/** Normalises a Fabric fill into a value the shared ColorPicker understands,
 *  keeping any alpha so the opacity control reflects the real fill. */
function toPickerColor(color: unknown, fallback = DEFAULT_TEXT_FILL): string {
  if (typeof color !== 'string' || !color.trim()) return fallback;
  return formatRgba(parseColor(color));
}

/** Same collapsible swatch + ColorPicker pattern used by Shadows, Strokes and 3D. */
function TextColorField({
  value, onChange, disabled = false, hint,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const hex = (() => {
    const c = parseColor(value);
    const byte = (n: number) => Math.round(n).toString(16).padStart(2, '0');
    return `#${byte(c.red)}${byte(c.green)}${byte(c.blue)}`.toUpperCase();
  })();
  return (
    <div data-testid="text-color-field">
      <button
        type="button"
        disabled={disabled}
        className="flex min-w-0 w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-label="Choose text color"
        data-testid="button-text-color"
      >
        <span className="pointer-events-none text-[11px] text-muted-foreground">Text Color</span>
        <span className="flex items-center gap-2">
          <span
            className="h-5 w-5 rounded-md border border-white/20"
            style={{
              backgroundImage: `linear-gradient(${value}, ${value}), repeating-conic-gradient(#777 0% 25%, #bbb 0% 50%)`,
              backgroundSize: '100% 100%, 8px 8px',
            }}
            aria-hidden="true"
          />
          <span className="font-mono text-[10px] text-muted-foreground">{hex}</span>
          <ChevronDown size={12} className={`text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </span>
      </button>
      {hint && <p className="px-2 pt-0.5 text-[10px] text-muted-foreground">{hint}</p>}
      <div className={`overflow-hidden transition-all duration-300 ${open && !disabled ? 'mt-2 max-h-80 opacity-100' : 'max-h-0 opacity-0'}`}>
        {open && !disabled && <ColorPicker value={value} onChange={onChange} />}
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold text-primary uppercase tracking-wider pt-1">{children}</p>;
}

interface CharacterRangeSelection {
  start: number;
  end: number;
}

export default function TextPanel({ controller }: TextPanelProps) {
  const { state, dispatch } = useEditor();
  const isOpen = state.activePanel === 'text';
  const obj = controller.selectedObject;
  const isText = obj?.type === 'i-text' || obj?.type === 'text' || obj?.type === 'textbox';
  const textObj = isText ? (obj as IText) : null;

  /* ── Edit-mode state ── */
  const [textContent, setTextContent] = useState('');
  const [textAlign, setTextAlign] = useState('left');
  const [selectedRange, setSelectedRange] = useState<CharacterRangeSelection | null>(null);
  const [textFill, setTextFill] = useState(DEFAULT_TEXT_FILL);
  const [fontFamily, setFontFamily] = useState('Inter');
  const [rangeBold, setRangeBold] = useState(false);
  const [rangeItalic, setRangeItalic] = useState(false);
  const [rangeUnderline, setRangeUnderline] = useState(false);

  /* ── Add-mode state ── */
  const [addContent, setAddContent] = useState('New Text');
  const [addTextAlign, setAddTextAlign] = useState('left');
  const [addFontFamily, setAddFontFamily] = useState('Inter');
  const [addFill, setAddFill] = useState(DEFAULT_NEW_TEXT_FILL);

  const selectedRangeRef = useRef<CharacterRangeSelection | null>(null);

  const updateSelectedRange = useCallback((start: number, endExclusive: number, text: string) => {
    const count = getCharacterCount(text);
    const safeStart = Math.max(0, Math.min(count, Math.floor(start)));
    const safeEnd = Math.max(safeStart, Math.min(count, Math.floor(endExclusive)));
    const nextRange = safeEnd > safeStart
      ? { start: safeStart, end: safeEnd - 1 }
      : null;
    selectedRangeRef.current = nextRange;
    setSelectedRange(nextRange);
  }, []);

  const updateRangeFromTextarea = useCallback((textarea: HTMLTextAreaElement) => {
    const start = getCharacterCount(textarea.value.slice(0, textarea.selectionStart));
    const end = getCharacterCount(textarea.value.slice(0, textarea.selectionEnd));
    updateSelectedRange(start, end, textarea.value);
  }, [updateSelectedRange]);

  /* ── Sync edit state from selected object ── */
  const syncFromObj = useCallback(() => {
    if (!textObj) {
      updateSelectedRange(0, 0, '');
      return;
    }
    setTextContent(textObj.text || '');
    setTextAlign((textObj.textAlign as string) || 'left');
    setFontFamily(String(textObj.fontFamily || 'Inter'));
    updateSelectedRange(
      textObj.isEditing ? textObj.selectionStart : 0,
      textObj.isEditing ? textObj.selectionEnd : 0,
      textObj.text || '',
    );
  }, [textObj, updateSelectedRange]);

  useEffect(() => { syncFromObj(); }, [syncFromObj]);

  useEffect(() => {
    const canvas = controller.getCanvas();
    if (!canvas || !textObj) return;

    const syncCanvasTextSelection = (event: { target: IText }) => {
      if (event.target !== textObj) return;
      const target = event.target;
      queueMicrotask(() => {
        updateSelectedRange(
          target.selectionStart,
          target.selectionEnd,
          target.text || '',
        );
      });
    };

    if (textObj.isEditing) {
      updateSelectedRange(textObj.selectionStart, textObj.selectionEnd, textObj.text || '');
    }
    canvas.on('text:selection:changed', syncCanvasTextSelection);
    return () => {
      canvas.off('text:selection:changed', syncCanvasTextSelection);
    };
  }, [controller, textObj, updateSelectedRange]);

  /* ── Apply helpers (edit mode) ── */
  const apply = useCallback((props: Record<string, unknown>) => {
    if (!textObj) return;
    textObj.set(props);
    textObj.initDimensions();
    textObj.setCoords();
    textObj.dirty = true;
    controller.getCanvas()?.renderAll();
    controller.commitChange();
  }, [textObj, controller]);

  const applyTextAlign = (v: string) => { if (!v) return; setTextAlign(v); apply({ textAlign: v }); };

  useEffect(() => {
    if (!textObj || !selectedRange) {
      setRangeBold(false);
      setRangeItalic(false);
      setRangeUnderline(false);
      setTextFill(toPickerColor(textObj?.fill));
      return;
    }
    const style = getCharacterRangeStyleState(
      textObj as IText & CanvasTextProperties,
      selectedRange.start,
      selectedRange.end,
    );
    setRangeBold(style.fontWeight === 'bold');
    setRangeItalic(style.fontStyle === 'italic');
    setRangeUnderline(style.underline === true);
    setTextFill(toPickerColor(style.fill ?? textObj.fill));
  }, [textObj, selectedRange]);

  const applyRangeStyle = (patch: CharacterStylePatch) => {
    const range = selectedRangeRef.current;
    if (!textObj || !range) return;
    applyCharacterRangeStyle(
      textObj as IText & CanvasTextProperties,
      range.start,
      range.end,
      patch,
    );
    controller.getCanvas()?.renderAll();
    controller.commitChange();
  };

  /* Text color: highlighted characters when a range is selected, otherwise the
     whole text. Both paths commit through the controller so live canvas sync
     and undo/redo history behave like the other studios. */
  const applyTextColor = (color: string) => {
    setTextFill(color);
    if (!textObj) return;
    if (selectedRangeRef.current) {
      applyRangeStyle({ fill: color });
      return;
    }
    textObj.set('fill', color);
    const typed = textObj as IText & CanvasTextProperties;
    if (typed.characterSpans?.some((span) => span.fill !== undefined)) {
      const count = getCharacterCount(textObj.text || '');
      if (count > 0) applyCharacterRangeStyle(typed, 0, count - 1, { fill: color });
    }
    textObj.dirty = true;
    controller.getCanvas()?.renderAll();
    controller.commitChange();
  };

  const rememberFont = (font: string) => {
    dispatch({
      type: 'SET_RECENT_FONTS',
      payload: [font, ...state.recentFonts.filter((recent) => recent !== font)].slice(0, 6),
    });
  };

  const applyFontFamily = (font: string) => {
    setFontFamily(font);
    apply({ fontFamily: font });
    rememberFont(font);
    // Re-measure once the face is actually available (custom/web fonts).
    document.fonts?.load?.(`16px "${font}"`).then(() => {
      if (!textObj) return;
      textObj.initDimensions();
      textObj.setCoords();
      textObj.dirty = true;
      controller.getCanvas()?.renderAll();
    }).catch(() => undefined);
  };

  const applyAddFontFamily = (font: string) => {
    setAddFontFamily(font);
    rememberFont(font);
  };

  const selectedText = selectedRange && textObj
    ? getCharacterTextRange(textObj.text || '', selectedRange.start, selectedRange.end)
    : '';
  const hasCharacterSelection = Boolean(selectedRange);

  /* ── Add text to canvas (Textbox for wrapping support) ── */
  const handleAddToCanvas = useCallback(() => {
    const canvas = controller.getCanvas();
    if (!canvas) return;

    const newText = new Textbox(addContent.trim() || 'New Text', {
      left: 0,
      top: 0,
      width: 250,
      fontSize: 48,
      fontFamily: addFontFamily,
      fontWeight: 'normal',
      fontStyle: 'normal',
      underline: false,
      textAlign: addTextAlign as 'left' | 'center' | 'right' | 'justify',
      fill: addFill,
    });
    newText.set({
      left: (state.canvasSize.width - newText.getScaledWidth()) / 2,
      top: (state.canvasSize.height - newText.getScaledHeight()) / 2,
    });
    newText.setCoords();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (newText as any)._name = addContent.trim() || 'New Text';
    // Keep explicitly authored text names when the layer panel derives names
    // from the object content.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (newText as any)._isCustomName = true;

    canvas.add(newText);
    canvas.setActiveObject(newText);
    canvas.renderAll();
    controller.pushUndoNow();
  }, [
    controller, state.canvasSize, addContent, addTextAlign, addFontFamily, addFill,
  ]);

  const fontSection = (value: string, onChange: (font: string) => void) => (
    <div className="space-y-2" data-testid="text-font-section">
      <SectionLabel>Font</SectionLabel>
      <FontPicker
        value={value}
        onChange={onChange}
        systemFonts={SYSTEM_FONTS}
        customFonts={state.customFonts}
        data-testid="text-font-picker"
      />
    </div>
  );

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && dispatch({ type: 'CLOSE_PANEL' })}>
      <ResponsiveDrawerWrapper
        className="rounded-t-2xl p-0"
        style={{ maxHeight: '88dvh', background: '#11141A', border: 'none', overflowY: 'auto' }}
        data-testid="text-panel"
      >
        <SheetHeader className="px-4 pt-4 pb-2">
          <SheetTitle className="text-sm font-semibold flex items-center gap-2">
            <Type size={15} className="text-primary" />
            {isText ? 'Edit Text' : 'Add Text'}
          </SheetTitle>
        </SheetHeader>

        {/* ════ ADD MODE ════ */}
        {!isText ? (
          <div className="px-4 space-y-4" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
            <SectionLabel>Text Content</SectionLabel>
            <textarea
              value={addContent}
              onChange={(e) => setAddContent(e.target.value)}
              rows={3}
              className="w-full rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary"
              style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: 'inherit', fontFamily: 'Inter' }}
              placeholder="Enter text…"
            />

            {fontSection(addFontFamily, applyAddFontFamily)}

            <TextColorField value={addFill} onChange={setAddFill} />

            <ToggleGroup type="single" value={addTextAlign} onValueChange={(v) => v && setAddTextAlign(v)} className="justify-start gap-1">
              <ToggleGroupItem value="left" className="h-9 w-9 p-0"><AlignLeft size={14} /></ToggleGroupItem>
              <ToggleGroupItem value="center" className="h-9 w-9 p-0"><AlignCenter size={14} /></ToggleGroupItem>
              <ToggleGroupItem value="right" className="h-9 w-9 p-0"><AlignRight size={14} /></ToggleGroupItem>
              <ToggleGroupItem value="justify" className="h-9 w-9 p-0"><AlignJustify size={14} /></ToggleGroupItem>
            </ToggleGroup>

            <Button type="button" className="w-full h-10 gap-2 font-semibold"
              style={{ background: 'linear-gradient(135deg, rgba(0,242,254,0.2) 0%, rgba(0,242,254,0.1) 100%)', border: '1px solid rgba(0,242,254,0.5)', color: '#00F2FE' }}
              onClick={handleAddToCanvas}>
              <Plus size={15} />Add to Canvas
            </Button>

            <FontUploader />

            <div className="h-2" />
          </div>

        ) : (

        /* ════ EDIT MODE ════ */
          <div className="px-4 space-y-4" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
            <SectionLabel>Content</SectionLabel>
            <textarea
              value={textContent}
              onChange={(e) => {
                const nextText = e.target.value;
                setTextContent(nextText);
                updateRangeFromTextarea(e.currentTarget);
                apply({
                  text: nextText,
                  typographyTransform: 'none',
                  typographyOriginalText: nextText,
                });
              }}
              onSelect={(e) => updateRangeFromTextarea(e.currentTarget)}
              onKeyUp={(e) => updateRangeFromTextarea(e.currentTarget)}
              onMouseUp={(e) => updateRangeFromTextarea(e.currentTarget)}
              rows={3}
              className="w-full rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary"
              style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: 'inherit', fontFamily: textObj?.fontFamily || 'Inter' }}
              placeholder="Enter text…"
            />

            {fontSection(fontFamily, applyFontFamily)}

            <Separator />
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <SectionLabel>Highlight Styling</SectionLabel>
                <p className="text-[10px] text-muted-foreground">
                  Select text here or directly on the canvas.
                </p>
              </div>
              {selectedRange && (
                <span className="max-w-[55%] truncate rounded-md border border-primary/25 bg-primary/10 px-2 py-1 text-[10px] text-primary"
                  title={selectedText}>
                  “{selectedText}”
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-2">
              <Button
                type="button"
                variant={rangeBold ? 'default' : 'secondary'}
                size="sm"
                className="h-9 min-w-9 font-bold"
                onClick={() => {
                  const next = !rangeBold;
                  setRangeBold(next);
                  applyRangeStyle({ fontWeight: next ? 'bold' : 'normal' });
                }}
                disabled={!hasCharacterSelection}
                aria-label="Toggle bold for character range"
                aria-pressed={rangeBold}
                data-testid="button-character-range-bold"
              >
                <Bold size={14} />
              </Button>
              <Button
                type="button"
                variant={rangeItalic ? 'default' : 'secondary'}
                size="sm"
                className="h-9 min-w-9 italic"
                onClick={() => {
                  const next = !rangeItalic;
                  setRangeItalic(next);
                  applyRangeStyle({ fontStyle: next ? 'italic' : 'normal' });
                }}
                disabled={!hasCharacterSelection}
                aria-label="Toggle italic for character range"
                aria-pressed={rangeItalic}
                data-testid="button-character-range-italic"
              >
                <Italic size={14} />
              </Button>
              <Button
                type="button"
                variant={rangeUnderline ? 'default' : 'secondary'}
                size="sm"
                className="h-9 min-w-9 underline"
                onClick={() => {
                  const next = !rangeUnderline;
                  setRangeUnderline(next);
                  applyRangeStyle({ underline: next });
                }}
                disabled={!hasCharacterSelection}
                aria-label="Toggle underline for character range"
                aria-pressed={rangeUnderline}
                data-testid="button-character-range-underline"
              >
                <Underline size={14} />
              </Button>
            </div>

            <TextColorField
              value={textFill}
              onChange={applyTextColor}
              hint={hasCharacterSelection ? 'Applies to the highlighted text.' : 'Applies to the whole text. Highlight characters to color only those.'}
            />

            <ToggleGroup type="single" value={textAlign} onValueChange={applyTextAlign} className="justify-start gap-1">
              <ToggleGroupItem value="left" className="h-9 w-9 p-0"><AlignLeft size={14} /></ToggleGroupItem>
              <ToggleGroupItem value="center" className="h-9 w-9 p-0"><AlignCenter size={14} /></ToggleGroupItem>
              <ToggleGroupItem value="right" className="h-9 w-9 p-0"><AlignRight size={14} /></ToggleGroupItem>
              <ToggleGroupItem value="justify" className="h-9 w-9 p-0"><AlignJustify size={14} /></ToggleGroupItem>
            </ToggleGroup>

            <Separator />
            <FontUploader />

            <div className="h-2" />
          </div>
        )}
      </ResponsiveDrawerWrapper>
    </Sheet>
  );
}
