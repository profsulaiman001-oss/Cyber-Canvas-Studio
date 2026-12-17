import { useRef } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useEditor } from '@/store/editorStore';
import { useToast } from '@/hooks/use-toast';
import localforage from 'localforage';

export const FONTS_STORE_KEY = 'spiexel_custom_fonts';

export interface StoredFont {
  name: string;
  data: ArrayBuffer;
  ext?: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function injectFontFace(fontName: string, buffer: ArrayBuffer, ext = 'ttf') {
  const styleId = `font-face-${fontName.replace(/\s+/g, '-').replace(/[^a-zA-Z0-9-_]/g, '')}`;
  const existing = document.getElementById(styleId);
  if (existing) existing.remove();

  const formatMap: Record<string, string> = {
    ttf: 'truetype',
    otf: 'opentype',
    woff: 'woff',
    woff2: 'woff2',
  };
  const format = formatMap[ext.toLowerCase()] || 'truetype';
  const mimeMap: Record<string, string> = {
    ttf: 'font/ttf',
    otf: 'font/otf',
    woff: 'font/woff',
    woff2: 'font/woff2',
  };
  const mime = mimeMap[ext.toLowerCase()] || 'font/ttf';
  const base64 = arrayBufferToBase64(buffer);
  const dataUrl = `data:${mime};base64,${base64}`;

  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `@font-face { font-family: '${fontName}'; src: url('${dataUrl}') format('${format}'); font-display: block; }`;
  document.head.appendChild(style);
}

export async function loadStoredFonts(
  dispatch: (action: { type: 'ADD_CUSTOM_FONT'; payload: string }) => void
) {
  const stored = await localforage.getItem<StoredFont[]>(FONTS_STORE_KEY);
  if (!stored) return;
  for (const font of stored) {
    try {
      const face = new FontFace(font.name, font.data);
      await face.load();
      document.fonts.add(face);
      injectFontFace(font.name, font.data, font.ext || 'ttf');
      dispatch({ type: 'ADD_CUSTOM_FONT', payload: font.name });
    } catch {
      // ignore corrupted entries
    }
  }
}

export async function renameStoredFont(
  oldName: string,
  newName: string,
  dispatch: (action: { type: 'ADD_CUSTOM_FONT' | 'REMOVE_CUSTOM_FONT'; payload: string }) => void
): Promise<boolean> {
  const trimmed = newName.trim();
  if (!trimmed || trimmed === oldName) return false;

  const stored = (await localforage.getItem<StoredFont[]>(FONTS_STORE_KEY)) || [];
  const entry = stored.find((f) => f.name === oldName);
  if (!entry) return false;
  if (stored.some((f) => f.name === trimmed)) return false;

  try {
    const face = new FontFace(trimmed, entry.data);
    await face.load();
    document.fonts.add(face);
    injectFontFace(trimmed, entry.data, entry.ext || 'ttf');
  } catch {
    return false;
  }

  const oldStyleId = `font-face-${oldName.replace(/\s+/g, '-').replace(/[^a-zA-Z0-9-_]/g, '')}`;
  document.getElementById(oldStyleId)?.remove();

  const updated = stored.map((f) => (f.name === oldName ? { ...f, name: trimmed } : f));
  await localforage.setItem(FONTS_STORE_KEY, updated);

  dispatch({ type: 'REMOVE_CUSTOM_FONT', payload: oldName });
  dispatch({ type: 'ADD_CUSTOM_FONT', payload: trimmed });

  return true;
}

export async function removeStoredFont(
  fontName: string,
  dispatch: (action: { type: 'REMOVE_CUSTOM_FONT'; payload: string }) => void
) {
  const stored = (await localforage.getItem<StoredFont[]>(FONTS_STORE_KEY)) || [];
  const updated = stored.filter((f) => f.name !== fontName);
  await localforage.setItem(FONTS_STORE_KEY, updated);

  const styleId = `font-face-${fontName.replace(/\s+/g, '-').replace(/[^a-zA-Z0-9-_]/g, '')}`;
  document.getElementById(styleId)?.remove();

  dispatch({ type: 'REMOVE_CUSTOM_FONT', payload: fontName });
}

/**
 * Register font files (.ttf / .otf / .woff / .woff2): load them, persist them and
 * add them to the font list. Shared by the "Upload Font" button and desktop
 * drag-and-drop so there is exactly one font loader.
 */
export async function installFontFiles(
  files: File[],
  dispatch: (action: { type: 'ADD_CUSTOM_FONT'; payload: string }) => void,
  toast: (options: { title: string; description: string; variant?: 'default' | 'destructive' }) => unknown,
): Promise<{ loaded: number; failed: number }> {
  if (files.length === 0) return { loaded: 0, failed: 0 };

  const stored = (await localforage.getItem<StoredFont[]>(FONTS_STORE_KEY)) || [];
  let loaded = 0;
  let failed = 0;

  await Promise.all(files.map(async (file) => {
    const extMatch = file.name.match(/\.(ttf|otf|woff2?)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'ttf';
    const rawName = file.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]/g, ' ').trim();
    const fontName = rawName || 'Custom Font';

    try {
      const buffer = await file.arrayBuffer();
      const face = new FontFace(fontName, buffer);
      await face.load();
      document.fonts.add(face);
      injectFontFace(fontName, buffer, ext);

      if (!stored.find((f) => f.name === fontName)) {
        stored.push({ name: fontName, data: buffer, ext });
      }

      dispatch({ type: 'ADD_CUSTOM_FONT', payload: fontName });
      loaded += 1;
    } catch {
      failed += 1;
    }
  }));

  await localforage.setItem(FONTS_STORE_KEY, stored);

  if (loaded > 0) {
    toast({ title: 'Fonts loaded', description: `${loaded} font${loaded > 1 ? 's' : ''} ready to use` });
  }
  if (failed > 0) {
    toast({ title: 'Font error', description: `${failed} file${failed > 1 ? 's' : ''} could not be loaded`, variant: 'destructive' });
  }
  return { loaded, failed };
}

export default function FontUploader({ disabled = false }: { disabled?: boolean }) {
  const { dispatch } = useEditor();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    await installFontFiles(files, dispatch, toast);

    if (inputRef.current) inputRef.current.value = '';
  };

  const handleButtonClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    inputRef.current?.click();
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        multiple
        onChange={handleFileSelect}
        className="hidden"
        data-testid="input-font-upload"
      />
      <Button
        type="button"
        variant="outline"
        className="h-9 w-full gap-2 rounded-lg text-xs font-medium hover:bg-[rgba(0,242,254,0.12)] hover:text-[#00F5FF]"
        style={{ background: 'rgba(0,242,254,0.06)', border: '1px solid rgba(0,242,254,0.35)', color: '#00F5FF' }}
        onClick={handleButtonClick}
        disabled={disabled}
        data-testid="button-upload-font"
      >
        <Upload size={14} style={{ color: '#00F5FF' }} />
        Upload Font
      </Button>
    </div>
  );
}
