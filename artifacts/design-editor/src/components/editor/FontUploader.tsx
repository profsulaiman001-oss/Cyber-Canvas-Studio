import { useRef, useSyncExternalStore } from 'react';
import { MoreVertical, Upload } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
 * menu item and desktop drag-and-drop so there is exactly one font loader.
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

/** Panel-header overflow (⋮) menu that hosts "Upload Font". The file input
 *  stays outside the menu so it survives the menu closing. */
export default function FontUploadMenu() {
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

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={FONT_ACCEPT}
        multiple
        onChange={handleFileSelect}
        className="hidden"
        data-testid="input-font-upload"
      />
      {progress && (
        <span className="font-mono text-[10px] text-primary" role="status">
          Importing {progress.done}/{progress.total}
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Text panel options"
            data-testid="button-text-panel-menu"
          >
            <MoreVertical size={14} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={6} className="z-[10060] w-44 border-cyan-400/20 bg-[#11141A] text-foreground">
          <DropdownMenuItem
            className="min-h-10 gap-2 text-xs"
            disabled={progress !== null}
            onSelect={() => inputRef.current?.click()}
            data-testid="button-upload-font"
          >
            <Upload size={14} className="text-primary" aria-hidden="true" />
            Upload Font
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
