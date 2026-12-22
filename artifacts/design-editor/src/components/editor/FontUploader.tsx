import { useRef, useSyncExternalStore } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useEditor } from '@/store/editorStore';
import { useToast } from '@/hooks/use-toast';
import { deleteStoredFont, getStoredFonts, putStoredFont, withFontLock } from '@/lib/fontStore';
import {
  getFontImportState, importFonts, registerFont, runLimited,
  setFontImportState, subscribeFontImport, unregisterFont,
} from '@/lib/fontImport';

// MIME types as well as extensions: some Android pickers ignore bare extensions.
const FONT_ACCEPT = [
  '.ttf', '.otf', '.woff', '.woff2',
  'font/ttf', 'font/otf', 'font/sfnt', 'font/woff', 'font/woff2',
  'application/x-font-ttf', 'application/x-font-otf', 'application/vnd.ms-opentype',
  'application/font-sfnt', 'application/octet-stream',
].join(',');

export async function loadStoredFonts(
  dispatch: (action: { type: 'ADD_CUSTOM_FONT'; payload: string }) => void
) {
  await runLimited(await getStoredFonts(), async (font) => {
    await registerFont(font.name, font.data); // a corrupt entry is skipped
    dispatch({ type: 'ADD_CUSTOM_FONT', payload: font.name });
  });
}

export async function renameStoredFont(
  oldName: string,
  newName: string,
  dispatch: (action: { type: 'ADD_CUSTOM_FONT' | 'REMOVE_CUSTOM_FONT'; payload: string }) => void
): Promise<boolean> {
  const trimmed = newName.trim();
  if (!trimmed || trimmed === oldName) return false;

  return withFontLock(async () => {
    const stored = await getStoredFonts();
    const entry = stored.find((f) => f.name === oldName);
    if (!entry) return false;
    if (stored.some((f) => f !== entry && f.name.toLowerCase() === trimmed.toLowerCase())) return false;

    try {
      await registerFont(trimmed, entry.data);
      await putStoredFont({ ...entry, name: trimmed });
      await deleteStoredFont(oldName);
    } catch {
      unregisterFont(trimmed);
      return false;
    }
    unregisterFont(oldName);

    dispatch({ type: 'REMOVE_CUSTOM_FONT', payload: oldName });
    dispatch({ type: 'ADD_CUSTOM_FONT', payload: trimmed });
    return true;
  });
}

export async function removeStoredFont(
  fontName: string,
  dispatch: (action: { type: 'REMOVE_CUSTOM_FONT'; payload: string }) => void
) {
  await withFontLock(() => deleteStoredFont(fontName));
  unregisterFont(fontName);
  dispatch({ type: 'REMOVE_CUSTOM_FONT', payload: fontName });
}

/**
 * Register font files (.ttf / .otf / .woff / .woff2). Shared by the "Upload Font"
 * button and desktop drag-and-drop so there is exactly one font loader.
 */
export async function installFontFiles(
  files: File[],
  dispatch: (action: { type: 'ADD_CUSTOM_FONT'; payload: string }) => void,
  toast: (options: { title: string; description: string; variant?: 'default' | 'destructive' }) => unknown,
): Promise<{ loaded: number; failed: number }> {
  if (files.length === 0) return { loaded: 0, failed: 0 };

  let results;
  try {
    results = await importFonts(files, (name) => dispatch({ type: 'ADD_CUSTOM_FONT', payload: name }));
  } catch {
    setFontImportState({ progress: null });
    toast({ title: 'Font error', description: 'Font storage could not be opened', variant: 'destructive' });
    return { loaded: 0, failed: files.length };
  }

  const failed = results.filter((r) => r.status === 'failed');
  const loaded = results.length - failed.length;
  if (failed.length > 0) {
    setFontImportState({
      report: results,
      retry: () => { void installFontFiles(failed.map((r) => r.file), dispatch, toast); },
    });
  } else {
    toast({ title: 'Fonts loaded', description: `${loaded} font${loaded > 1 ? 's' : ''} ready to use` });
  }
  return { loaded, failed: failed.length };
}

export default function FontUploader({ disabled = false }: { disabled?: boolean }) {
  const { dispatch } = useEditor();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const { progress } = useSyncExternalStore(subscribeFontImport, getFontImportState);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    e.target.value = '';
    await installFontFiles(files, dispatch, toast);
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
        accept={FONT_ACCEPT}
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
        disabled={disabled || progress !== null}
        data-testid="button-upload-font"
      >
        <Upload size={14} style={{ color: '#00F5FF' }} />
        {progress ? `Importing ${progress.done}/${progress.total}` : 'Upload Font'}
      </Button>
    </div>
  );
}
