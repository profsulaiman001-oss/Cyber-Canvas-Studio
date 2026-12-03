import { useCallback, useEffect, useRef, useState } from 'react';
import { IText } from 'fabric';
import type { CanvasController } from '@/hooks/useFabricCanvas';
import { useEditor } from '@/store/editorStore';
import type { CanvasTextProperties } from '@/types/canvas';
import { usePanelOutsideDismissal } from './usePanelOutsideDismissal';
import TypographyQuickStrip from './TypographyQuickStrip';
import type { TypographyTransform } from './TypographyStudio';

interface TypographyPanelProps {
  controller: CanvasController;
}

const DEFAULT_VALUES = {
  fontSize: 48,
  letterSpacing: 0,
  lineHeight: 1.16,
  wordSpacing: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}

function isTextObject(object: { type?: string } | null): object is IText & CanvasTextProperties {
  return object?.type === 'i-text' || object?.type === 'text' || object?.type === 'textbox';
}

function transformText(text: string, transform: TypographyTransform): string {
  if (transform === 'uppercase') return text.toLocaleUpperCase();
  if (transform === 'lowercase') return text.toLocaleLowerCase();
  if (transform === 'capitalize') {
    return text
      .toLocaleLowerCase()
      .replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_match, separator: string, letter: string) => (
        `${separator}${letter.toLocaleUpperCase()}`
      ));
  }
  return text;
}

export default function TypographyPanel({ controller }: TypographyPanelProps) {
  const { state } = useEditor();
  const panelRef = useRef<HTMLDivElement>(null);
  const selectedObject = controller.selectedObject;
  const textObj = isTextObject(selectedObject) ? selectedObject : null;
  const [fontSize, setFontSize] = useState(DEFAULT_VALUES.fontSize);
  const [letterSpacing, setLetterSpacing] = useState(DEFAULT_VALUES.letterSpacing);
  const [lineHeight, setLineHeight] = useState(DEFAULT_VALUES.lineHeight);
  const [wordSpacing, setWordSpacing] = useState(DEFAULT_VALUES.wordSpacing);
  const [textTransform, setTextTransform] = useState<TypographyTransform>('none');

  useEffect(() => {
    if (!textObj) {
      setFontSize(DEFAULT_VALUES.fontSize);
      setLetterSpacing(DEFAULT_VALUES.letterSpacing);
      setLineHeight(DEFAULT_VALUES.lineHeight);
      setWordSpacing(DEFAULT_VALUES.wordSpacing);
      setTextTransform('none');
      return;
    }

    const size = Number(textObj.fontSize) || DEFAULT_VALUES.fontSize;
    setFontSize(size);
    setLetterSpacing(((Number(textObj.charSpacing) || 0) * size) / 1000);
    setLineHeight(Number(textObj.lineHeight) || DEFAULT_VALUES.lineHeight);
    setWordSpacing(Number(textObj.wordSpacing) || 0);
    setTextTransform(textObj.typographyTransform || 'none');
  }, [textObj, state.activePanel]);

  usePanelOutsideDismissal({
    active: state.activePanel === 'typography',
    panelRef,
    triggerSelector: '[data-testid="toolbar-typography"]',
  });

  const applyTextProps = useCallback((props: Record<string, unknown>) => {
    if (!textObj) return;
    textObj.set(props);
    textObj.initDimensions();
    textObj.setCoords();
    textObj.dirty = true;
    controller.getCanvas()?.renderAll();
    controller.commitChange();
  }, [controller, textObj]);

  const handleFontSizeChange = (value: number) => {
    const next = clamp(value, 8, 300);
    setFontSize(next);
    applyTextProps({
      fontSize: next,
      charSpacing: (letterSpacing * 1000) / next,
    });
  };

  const handleLetterSpacingChange = (value: number) => {
    const next = clamp(value, -50, 200);
    setLetterSpacing(next);
    applyTextProps({
      charSpacing: (next * 1000) / Math.max(1, fontSize),
    });
  };

  const handleLineHeightChange = (value: number) => {
    const next = clamp(value, 0.5, 4);
    setLineHeight(next);
    applyTextProps({ lineHeight: next });
  };

  const handleWordSpacingChange = (value: number) => {
    const next = clamp(value, -50, 200);
    setWordSpacing(next);
    applyTextProps({ wordSpacing: next });
  };

  const handleTextTransformChange = (next: TypographyTransform) => {
    if (!textObj) return;
    const originalText = textObj.typographyOriginalText ?? textObj.text ?? '';
    const properties: Record<string, unknown> = {
      text: transformText(originalText, next),
      typographyTransform: next,
      typographyOriginalText: next === 'none' ? undefined : originalText,
    };
    setTextTransform(next);
    applyTextProps(properties);
  };

  if (state.activePanel !== 'typography') return null;

  return (
    <div ref={panelRef}>
      <TypographyQuickStrip
        hasTextSelection={!!textObj}
        fontSize={fontSize}
        letterSpacing={letterSpacing}
        lineHeight={lineHeight}
        wordSpacing={wordSpacing}
        textTransform={textTransform}
        onFontSizeChange={handleFontSizeChange}
        onLetterSpacingChange={handleLetterSpacingChange}
        onLineHeightChange={handleLineHeightChange}
        onWordSpacingChange={handleWordSpacingChange}
        onTextTransformChange={handleTextTransformChange}
      />
    </div>
  );
}
