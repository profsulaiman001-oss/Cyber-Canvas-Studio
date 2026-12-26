import { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { Search, Trash2, Type, Check, ChevronDown, Pencil, MoreVertical } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { removeStoredFont, renameStoredFont } from './FontUploader';
import { useEditor } from '@/store/editorStore';
import { useToast } from '@/hooks/use-toast';
import { useDock } from '@/components/layout/DockContext';

interface FontPickerProps {
  value: string;
  onChange: (font: string) => void;
  systemFonts: string[];
  customFonts: string[];
  'data-testid'?: string;
}

export const SYSTEM_FONTS = ['Inter', 'Georgia', 'Arial', 'Verdana', 'Times New Roman', 'Courier New', 'Impact'];

const PREVIEW_TEXT = 'The quick brown fox jumps';
/* Target heights for the scrollable font list. Mobile sheets get ~48% of the
   viewport (clamped 260-420px); the desktop dock is more generous (up to 560px). */
const MOBILE_LIST_MIN = 260;
const MOBILE_LIST_MAX = 420;
const DOCK_LIST_MAX = 560;
const LIST_ABSOLUTE_MIN = 160;
const HEADER_FALLBACK_HEIGHT = 112;

function getTargetListHeight(docked: boolean): number {
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  if (docked) return Math.min(DOCK_LIST_MAX, Math.max(MOBILE_LIST_MAX, Math.round(vh * 0.6)));
  return Math.min(MOBILE_LIST_MAX, Math.max(MOBILE_LIST_MIN, Math.round(vh * 0.48)));
}

/** Nearest ancestor that clips/scrolls its content (sheet, dock, modal). */
function getScrollParent(node: HTMLElement | null): HTMLElement | null {
  let current = node?.parentElement ?? null;
  while (current) {
    const { overflowY } = window.getComputedStyle(current);
    if (/(auto|scroll|hidden|clip)/.test(overflowY)) return current;
    current = current.parentElement;
  }
  return null;
}

export default function FontPicker({ value, onChange, systemFonts, customFonts, 'data-testid': testId }: FontPickerProps) {
  const { dispatch } = useEditor();
  const { toast } = useToast();
  const { docked } = useDock();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [renamingFont, setRenamingFont] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [hoveredFont, setHoveredFont] = useState<string | null>(null);
  const [listMaxHeight, setListMaxHeight] = useState(() => getTargetListHeight(docked));
  const [menuFont, setMenuFont] = useState<string | null>(null);
  /* The row menu is portalled outside this picker, so its presses and Escape
     must not count as "outside" and close the font list. */
  const menuOpenRef = useRef(false);
  const touchPressRef = useRef(false);
  /* Dialog to open once the row menu has fully closed (avoids focus fights). */
  const menuActionRef = useRef<(() => void) | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);

  const sortedCustom = useMemo(() => [...customFonts].sort((a, b) => a.localeCompare(b)), [customFonts]);

  const filteredSystem = useMemo(
    () => systemFonts.filter((f) => f.toLowerCase().includes(query.trim().toLowerCase())),
    [systemFonts, query]
  );
  const filteredCustom = useMemo(
    () => sortedCustom.filter((f) => f.toLowerCase().includes(query.trim().toLowerCase())),
    [sortedCustom, query]
  );

  const previewFont = hoveredFont || value;

  const handleSelect = (font: string) => {
    onChange(font);
    setOpen(false);
    setQuery('');
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const fontName = pendingDelete;
    await removeStoredFont(fontName, dispatch);
    toast({ title: 'Font removed', description: `"${fontName}" deleted` });
    if (value === fontName && filteredSystem[0]) {
      onChange(filteredSystem[0]);
    }
    setPendingDelete(null);
  };

  useEffect(() => {
    if (renamingFont) setRenameValue(renamingFont);
  }, [renamingFont]);

  const confirmRename = async () => {
    if (!renamingFont) return;
    const oldName = renamingFont;
    const newName = renameValue.trim();
    if (!newName || newName === oldName) { setRenamingFont(null); return; }
    if (customFonts.includes(newName) || systemFonts.includes(newName)) {
      toast({ title: 'Name unavailable', description: `A font named "${newName}" already exists`, variant: 'destructive' });
      return;
    }
    const ok = await renameStoredFont(oldName, newName, dispatch);
    if (ok) {
      toast({ title: 'Font renamed', description: `"${oldName}" is now "${newName}"` });
      if (value === oldName) onChange(newName);
    } else {
      toast({ title: 'Rename failed', description: 'Could not rename this font', variant: 'destructive' });
    }
    setRenamingFont(null);
  };

  const setRowMenu = (font: string | null) => {
    menuOpenRef.current = font !== null;
    setMenuFont(font);
  };

  const closeDropdown = () => {
    setRowMenu(null);
    setOpen(false);
    setQuery('');
    setHoveredFont(null);
  };

  /* Size the list. The dropdown always opens below the trigger; the sheet /
     dock is a scroll container, so the open dropdown scrolls into view (see the
     scrollIntoView effect). The list gets a tall target height, only reduced
     so header + list never exceed the visible area of the sheet / dock. */
  useLayoutEffect(() => {
    if (!open) return;
    const target = getTargetListHeight(docked);
    const scrollParent = getScrollParent(containerRef.current);
    const bounds = scrollParent
      ? scrollParent.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight };
    const visible = Math.min(bounds.bottom, window.innerHeight) - Math.max(bounds.top, 0);
    const headerHeight = headerRef.current?.offsetHeight ?? HEADER_FALLBACK_HEIGHT;
    // Leave room for the trigger row (~36px) plus a little breathing space.
    const fit = visible - headerHeight - 36 - 24;
    setListMaxHeight(Math.max(LIST_ABSOLUTE_MIN, Math.min(target, fit)));
  }, [open, docked]);

  /* Close on outside press / Escape. The dropdown lives in the normal React
     tree (no portal), so it is never trapped behind sheet focus-locks. */
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuOpenRef.current) return;
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeDropdown();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !menuOpenRef.current) {
        event.stopPropagation();
        closeDropdown();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  /* Keep the trigger visible when the dropdown opens inside a scrolling sheet. */
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      dropdownRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return (
    <>
      <div ref={containerRef} className="relative z-20 w-full" data-testid="font-picker">
        <button
          ref={triggerRef}
          type="button"
          data-testid={testId}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => (open ? closeDropdown() : setOpen(true))}
          className="w-full h-9 px-3 rounded-lg text-xs flex items-center justify-between gap-2 border border-white/10 bg-white/[0.03] transition-colors hover:border-primary/40"
          style={{ fontFamily: value }}
        >
          <span className="truncate">{value || 'Select font'}</span>
          <ChevronDown size={14} className={`opacity-60 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && (
          <div
            ref={dropdownRef}
            role="listbox"
            className={`absolute left-0 right-0 overflow-hidden rounded-xl border border-cyan-400/25 text-popover-foreground shadow-2xl top-full mt-1`}
            style={{ zIndex: 10050, background: '#11141A', minWidth: 0 }}
            data-testid="font-picker-dropdown"
          >
          <div ref={headerRef} className="sticky top-0 z-10 p-2.5 border-b border-white/10 bg-[#11141A] space-y-2">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus={!window.matchMedia?.('(pointer: coarse)').matches}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search fonts..."
                data-testid="input-font-search"
                className="w-full h-10 pl-8 pr-2 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
              />
            </div>
            {previewFont && (
              <div
                className="px-3 py-2 rounded-md text-sm truncate"
                style={{ fontFamily: previewFont, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
                data-testid="text-font-preview"
              >
                {PREVIEW_TEXT}
              </div>
            )}
          </div>

          <div
            style={{ maxHeight: `${listMaxHeight}px`, overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            onTouchMove={(e) => e.stopPropagation()}
          >
            {filteredSystem.length === 0 && filteredCustom.length === 0 && (
              <div className="px-3 py-4 text-xs text-center text-muted-foreground">No fonts found</div>
            )}

            {filteredSystem.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => handleSelect(f)}
                onMouseEnter={() => setHoveredFont(f)}
                onMouseLeave={() => setHoveredFont(null)}
                className="w-full min-h-11 flex items-center justify-between gap-2 px-3 py-2.5 text-sm text-left hover:bg-white/5 active:bg-white/10"
                style={{ fontFamily: f }}
              >
                <span className="truncate">{f}</span>
                {value === f && <Check size={13} className="text-primary flex-shrink-0" />}
              </button>
            ))}

            {filteredCustom.length > 0 && (
              <>
                <div className="px-3 py-1.5 text-[10px] text-muted-foreground font-medium sticky top-0 z-[1] border-t border-white/10 bg-[#11141A]">
                  Custom fonts
                </div>
                {filteredCustom.map((f) => (
                  <div
                    key={f}
                    className="w-full min-h-11 flex items-center justify-between gap-1 pl-3 pr-1 py-1 text-sm hover:bg-white/5"
                    onMouseEnter={() => setHoveredFont(f)}
                    onMouseLeave={() => setHoveredFont(null)}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelect(f)}
                      className="flex items-center gap-2 min-w-0 flex-1 min-h-10 text-left"
                      style={{ fontFamily: f }}
                    >
                      <Type size={11} className="text-primary flex-shrink-0" />
                      <span className="truncate">{f}</span>
                      {value === f && <Check size={13} className="text-primary flex-shrink-0" />}
                    </button>
                    <DropdownMenu open={menuFont === f} onOpenChange={(o) => setRowMenu(o ? f : null)}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          /* Touch opens on tap, not press, so scrolling the list never opens a menu. */
                          onPointerDown={(e) => {
                            touchPressRef.current = e.pointerType === 'touch';
                            if (touchPressRef.current) e.preventDefault();
                          }}
                          onClick={() => {
                            if (touchPressRef.current) setRowMenu(f);
                            touchPressRef.current = false;
                          }}
                          className="text-muted-foreground hover:text-primary h-10 w-10 inline-flex items-center justify-center rounded-lg hover:bg-primary/10 flex-shrink-0"
                          aria-label={`Actions for ${f}`}
                          data-testid={`button-font-actions-${f}`}
                        >
                          <MoreVertical size={14} aria-hidden="true" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        sideOffset={4}
                        className="z-[10060] w-40 border-cyan-400/20 bg-[#11141A] text-foreground"
                        onCloseAutoFocus={(e) => {
                          const action = menuActionRef.current;
                          if (!action) return;
                          menuActionRef.current = null;
                          e.preventDefault();
                          action();
                        }}
                      >
                        <DropdownMenuItem
                          className="min-h-10 gap-2 text-xs"
                          onSelect={() => { menuActionRef.current = () => setRenamingFont(f); }}
                          data-testid={`button-rename-font-${f}`}
                        >
                          <Pencil size={14} className="text-primary" aria-hidden="true" />
                          Edit name
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-10 gap-2 text-xs text-destructive focus:text-red-400"
                          onSelect={() => { menuActionRef.current = () => setPendingDelete(f); }}
                          data-testid={`button-delete-font-${f}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ))}
              </>
            )}
          </div>
          </div>
        )}
      </div>

      <AlertDialog open={!!renamingFont} onOpenChange={(o) => !o && setRenamingFont(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rename font</AlertDialogTitle>
            <AlertDialogDescription>
              Choose a new name for {renamingFont ? `"${renamingFont}"` : 'this font'}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmRename(); } }}
            className="w-full h-9 px-3 rounded-md text-sm focus:outline-none focus:ring-1 focus:ring-primary"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', fontFamily: renamingFont || undefined }}
            data-testid="input-rename-font"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRename} data-testid="button-confirm-rename-font">Save</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete font?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this font{pendingDelete ? ` ("${pendingDelete}")` : ''}? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} data-testid="button-confirm-delete-font">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
