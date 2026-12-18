import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Check,
  Clock,
  Copy,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Pencil,
  Replace,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useProjects, type Project } from '@/hooks/useProjects';
import { useToast } from '@/hooks/use-toast';
import { isDefaultDesignName } from '@/hooks/useDocumentTabs';
import { readStoredPages } from '@/lib/pages';

/**
 * Desktop Project Browser (File ▸ Open Projects… / Ctrl+O).
 *
 * A pure view over the existing project store: every list / duplicate / rename /
 * delete call goes through useProjects, and everything that touches the editor
 * (open in a tab, replace the active tab, .spx import / export) is handed in as
 * a callback that DesignEditor wires to the existing tab + .spx handlers.
 * It never reads or writes `activePanel`, so the right dock is never touched.
 */

const ACCENT = '#00F5FF';
const SURFACE = '#0d1219';
const SURFACE_RAISED = '#161B22';
const BORDER = '1px solid rgba(255,255,255,0.08)';
const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

type FilterId = 'all' | 'recent' | 'carousels' | 'untitled';
type SortId = 'recent' | 'name' | 'dimensions';

const FILTERS: { id: FilterId; label: string; icon: typeof FolderOpen }[] = [
  { id: 'all', label: 'All Projects', icon: FolderOpen },
  { id: 'recent', label: 'Recent', icon: Clock },
  { id: 'carousels', label: 'Carousels', icon: Layers },
  { id: 'untitled', label: 'Untitled', icon: ImageIcon },
];

export interface ProjectBrowserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Project shown in the active tab (its live canvas may be newer than storage). */
  activeProjectId: string | null;
  /** Projects that currently have a document tab. */
  openProjectIds: string[];
  /** false once the tab limit is reached: opening then takes over the active tab. */
  canAddTab: boolean;
  /** Persist the live canvas so stored copies (duplicate, preview) are current. */
  onFlushActive: () => Promise<void>;
  /** Open (or focus) the project in a document tab. Resolves false when nothing happened. */
  onOpenInNewTab: (project: Project) => Promise<boolean>;
  /** Load the project into the active tab. Resolves false when nothing happened. */
  onReplaceCurrent: (project: Project) => Promise<boolean>;
  onExportSpx: (project: Project) => Promise<void>;
  onImportSpx: () => void;
  /** The active project was renamed here: keep the editor's title in sync. */
  onActiveRenamed: (name: string) => void;
  /** A project was deleted here. */
  onProjectDeleted?: (id: string) => void;
}

interface Meta {
  pages: number;
  isCarousel: boolean;
  isUntitled: boolean;
}

function readMeta(project: Project): Meta {
  let pages = 1;
  try {
    pages = readStoredPages(project.canvasJSON)?.pages.length ?? 1;
  } catch {
    pages = 1;
  }
  return {
    pages,
    isCarousel: pages > 1,
    isUntitled: isDefaultDesignName(project.name) || /^untitled\b/i.test(project.name.trim()),
  };
}

function formatDate(ts: number): string {
  if (!ts) return 'Unknown';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(ts: number): string {
  if (!ts) return 'Unknown';
  return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function ProjectBrowserModal({
  open,
  onOpenChange,
  activeProjectId,
  openProjectIds,
  canAddTab,
  onFlushActive,
  onOpenInNewTab,
  onReplaceCurrent,
  onExportSpx,
  onImportSpx,
  onActiveRenamed,
  onProjectDeleted,
}: ProjectBrowserModalProps) {
  const { listProjects, loadProject, deleteProject, renameProject, duplicateProject } = useProjects();
  const { toast } = useToast();
  const searchRef = useRef<HTMLInputElement>(null);
  /** Enter / Escape already settled the rename; the blur that follows unmounting must not commit again. */
  const renameSettledRef = useRef(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortId>('recent');
  const [filter, setFilter] = useState<FilterId>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [working, setWorking] = useState<'open' | 'replace' | 'export' | null>(null);

  const openIds = useMemo(() => new Set(openProjectIds), [openProjectIds]);

  const refresh = useCallback(async () => {
    try {
      setProjects(await listProjects());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [listProjects]);

  // Load fresh data each time the browser opens; reset transient UI state.
  useEffect(() => {
    if (!open) return;
    setStatus('loading');
    setQuery('');
    setFilter('all');
    setRenamingId(null);
    setWorking(null);
    setSelectedId(activeProjectId);
    void refresh();
    // activeProjectId only seeds the initial selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refresh]);

  const metaById = useMemo(() => {
    const map = new Map<string, Meta>();
    projects.forEach((project) => map.set(project.id, readMeta(project)));
    return map;
  }, [projects]);

  const counts = useMemo(() => {
    const now = Date.now();
    const result: Record<FilterId, number> = { all: projects.length, recent: 0, carousels: 0, untitled: 0 };
    projects.forEach((project) => {
      const meta = metaById.get(project.id);
      if (now - project.updatedAt <= RECENT_WINDOW_MS) result.recent += 1;
      if (meta?.isCarousel) result.carousels += 1;
      if (meta?.isUntitled) result.untitled += 1;
    });
    return result;
  }, [projects, metaById]);

  const visible = useMemo(() => {
    const now = Date.now();
    const q = query.trim().toLocaleLowerCase();
    const filtered = projects.filter((project) => {
      const meta = metaById.get(project.id);
      if (filter === 'recent' && now - project.updatedAt > RECENT_WINDOW_MS) return false;
      if (filter === 'carousels' && !meta?.isCarousel) return false;
      if (filter === 'untitled' && !meta?.isUntitled) return false;
      return !q || project.name.toLocaleLowerCase().includes(q);
    });
    return filtered.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'dimensions') return b.canvasWidth * b.canvasHeight - a.canvasWidth * a.canvasHeight;
      return b.updatedAt - a.updatedAt;
    });
  }, [projects, metaById, query, filter, sortBy]);

  // Keep a valid selection so the inspector is never empty while results exist.
  useEffect(() => {
    if (!open || status !== 'ready') return;
    if (visible.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (!selectedId || !visible.some((project) => project.id === selectedId)) {
      setSelectedId(visible[0].id);
    }
  }, [open, status, visible, selectedId]);

  const selected = useMemo(
    () => visible.find((project) => project.id === selectedId) ?? null,
    [visible, selectedId],
  );
  const selectedMeta = selected ? metaById.get(selected.id) : undefined;
  const selectedIsOpen = selected ? openIds.has(selected.id) : false;
  const selectedIsActive = selected ? selected.id === activeProjectId : false;

  const fail = useCallback((title: string, error: unknown) => {
    toast({
      title,
      description: error instanceof Error ? error.message : 'Something went wrong. Please try again.',
      variant: 'destructive',
    });
  }, [toast]);

  /* ── card actions (all through the existing project store) ── */

  const startRename = (project: Project) => {
    renameSettledRef.current = false;
    setRenamingId(project.id);
    setRenameDraft(project.name);
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft('');
  };

  const commitRename = async (project: Project) => {
    const nextName = renameDraft.trim();
    if (!nextName || nextName === project.name) {
      cancelRename();
      return;
    }
    setBusyId(project.id);
    try {
      await renameProject(project.id, nextName);
      if (project.id === activeProjectId) onActiveRenamed(nextName);
      await refresh();
      toast({ title: 'Project renamed', description: `“${nextName}” is ready to use.` });
    } catch (error) {
      fail('Rename failed', error);
    } finally {
      setBusyId(null);
      cancelRename();
    }
  };

  const handleDuplicate = async (project: Project) => {
    setBusyId(project.id);
    try {
      if (project.id === activeProjectId) await onFlushActive();
      const fresh = (await loadProject(project.id)) ?? project;
      const copy = await duplicateProject(fresh);
      await refresh();
      setSelectedId(copy.id);
      toast({ title: 'Project duplicated', description: `“${copy.name}” was created.` });
    } catch (error) {
      fail('Duplicate failed', error);
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const project = deleteTarget;
    setBusyId(project.id);
    try {
      await deleteProject(project.id);
      onProjectDeleted?.(project.id);
      await refresh();
      toast({ title: 'Project deleted', description: `“${project.name}” was removed.` });
    } catch (error) {
      fail('Delete failed', error);
    } finally {
      setBusyId(null);
      setDeleteTarget(null);
    }
  };

  /* ── inspector actions (handed to the editor) ── */

  const handleOpenInNewTab = async (project: Project) => {
    if (working) return;
    setWorking('open');
    try {
      // Always hand over fresh data: the active project may have unsaved edits.
      if (project.id === activeProjectId) await onFlushActive();
      if (await onOpenInNewTab((await loadProject(project.id)) ?? project)) onOpenChange(false);
    } catch (error) {
      fail('Couldn’t open project', error);
    } finally {
      setWorking(null);
    }
  };

  const handleReplaceCurrent = async (project: Project) => {
    if (working) return;
    setWorking('replace');
    try {
      if (await onReplaceCurrent((await loadProject(project.id)) ?? project)) onOpenChange(false);
    } catch (error) {
      fail('Couldn’t replace the current design', error);
    } finally {
      setWorking(null);
    }
  };

  const handleExport = async (project: Project) => {
    if (working) return;
    setWorking('export');
    try {
      if (project.id === activeProjectId) await onFlushActive();
      await onExportSpx((await loadProject(project.id)) ?? project);
    } catch (error) {
      fail('Export failed', error);
    } finally {
      setWorking(null);
    }
  };

  const handleImport = () => {
    onOpenChange(false);
    onImportSpx();
  };

  /* ── keyboard: keep editor shortcuts out, Ctrl/Cmd+O closes ── */
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Radix closes the modal (or the layer on top of it) from its own Escape listener;
    // stopping the event here only keeps it from also reaching the editor's shortcuts.
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
      return;
    }
    // Delete / arrows / Escape / tool letters must never reach the canvas while browsing.
    event.stopPropagation();
  };

  const total = projects.length;
  const countLabel = visible.length === total
    ? `${total} ${total === 1 ? 'project' : 'projects'}`
    : `${visible.length} of ${total} projects`;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          data-testid="project-browser-backdrop"
        />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 flex h-[82vh] w-[calc(100vw-48px)] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl shadow-2xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          style={{ background: SURFACE, border: BORDER, boxShadow: '0 30px 80px rgba(0,0,0,0.6)' }}
          onKeyDown={handleKeyDown}
          onWheel={(event) => event.stopPropagation()}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus();
          }}
          onEscapeKeyDown={(event) => {
            // Escape while renaming cancels the rename only.
            if (renamingId) event.preventDefault();
          }}
          aria-describedby={undefined}
          data-testid="project-browser"
        >
          {/* ── Header ── */}
          <header
            className="flex flex-shrink-0 items-center gap-3 px-4 py-3"
            style={{ background: SURFACE_RAISED, borderBottom: BORDER }}
          >
            <DialogPrimitive.Title className="mr-1 text-sm font-semibold tracking-wide text-white">
              Open Projects
            </DialogPrimitive.Title>
            <div className="relative min-w-0 flex-1 max-w-md">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search projects"
                aria-label="Search projects"
                className="h-9 border-white/10 bg-black/30 pl-9 text-sm focus-visible:ring-1 focus-visible:ring-[#00F5FF]/60"
                data-testid="input-project-browser-search"
              />
            </div>
            <Select value={sortBy} onValueChange={(value) => setSortBy(value as SortId)}>
              <SelectTrigger
                className="h-9 w-[150px] border-white/10 bg-black/30 text-xs"
                aria-label="Sort projects"
                data-testid="select-project-browser-sort"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Sort: Recent</SelectItem>
                <SelectItem value="name">Sort: Name</SelectItem>
                <SelectItem value="dimensions">Sort: Dimensions</SelectItem>
              </SelectContent>
            </Select>
            <button
              type="button"
              onClick={handleImport}
              className="inline-flex h-9 items-center gap-2 rounded-md px-3 text-xs font-medium transition-colors hover:bg-[#00F5FF]/10"
              style={{ border: '1px solid rgba(0,245,255,0.35)', color: ACCENT }}
              data-testid="button-project-browser-import"
            >
              <Upload size={13} /> Import .spx...
            </button>
            <span
              className="min-w-[88px] text-right text-[11px] uppercase tracking-[0.14em] text-white/45"
              aria-live="polite"
              data-testid="text-project-browser-count"
            >
              {status === 'ready' ? countLabel : ' '}
            </span>
            <DialogPrimitive.Close
              className="rounded-md p-1.5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F5FF]"
              aria-label="Close"
            >
              <X size={16} />
            </DialogPrimitive.Close>
          </header>

          {/* ── Three-zone body ── */}
          <div className="flex min-h-0 flex-1">
            {/* Left filter rail */}
            <nav
              className="flex w-52 flex-shrink-0 flex-col gap-1 p-3"
              style={{ background: SURFACE_RAISED, borderRight: BORDER }}
              aria-label="Project filters"
            >
              {FILTERS.map(({ id, label, icon: Icon }) => {
                const active = filter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    aria-pressed={active}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F5FF]"
                    style={{
                      background: active ? 'rgba(0,245,255,0.10)' : 'transparent',
                      color: active ? ACCENT : 'rgba(255,255,255,0.72)',
                      boxShadow: active ? 'inset 2px 0 0 #00F5FF' : undefined,
                    }}
                    data-testid={`filter-${id}`}
                  >
                    <Icon size={15} className="flex-shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <span className="text-[11px] tabular-nums opacity-60">{counts[id]}</span>
                  </button>
                );
              })}
              <p className="mt-auto px-3 pt-4 text-[10.5px] leading-relaxed text-white/35">
                Recent shows projects edited in the last 7 days. Carousels are multi-page designs.
              </p>
            </nav>

            {/* Center thumbnail grid */}
            <section className="min-w-0 flex-1 overflow-y-auto p-4" style={{ background: SURFACE }} data-testid="project-browser-grid">
              {status === 'loading' ? (
                <CenterMessage title="Loading projects…" />
              ) : status === 'error' ? (
                <CenterMessage
                  title="Projects couldn’t be loaded"
                  hint="Local storage could not be read."
                  action={{ label: 'Try again', onClick: () => { setStatus('loading'); void refresh(); } }}
                />
              ) : visible.length === 0 ? (
                total === 0 ? (
                  <CenterMessage title="No saved projects yet" hint="Save a design, or import a .spx file to see it here." />
                ) : (
                  <CenterMessage
                    title="No matching projects"
                    hint={query ? 'Try a different title or clear the search.' : 'Nothing in this filter yet.'}
                  />
                )
              ) : (
                <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(176px, 1fr))' }}>
                  {visible.map((project) => {
                    const meta = metaById.get(project.id);
                    const isSelected = project.id === selectedId;
                    const isOpenTab = openIds.has(project.id);
                    const isActive = project.id === activeProjectId;
                    const isBusy = busyId === project.id;
                    const renaming = renamingId === project.id;
                    const renameBlocked = isOpenTab && !isActive;
                    return (
                      <div
                        key={project.id}
                        className="group relative flex flex-col rounded-xl p-2 transition-colors"
                        style={{
                          background: isSelected ? 'rgba(0,245,255,0.07)' : SURFACE_RAISED,
                          border: isSelected ? '1px solid rgba(0,245,255,0.55)' : BORDER,
                        }}
                        data-testid={`project-card-${project.id}`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedId(project.id)}
                          onDoubleClick={() => void handleOpenInNewTab(project)}
                          aria-pressed={isSelected}
                          aria-label={`Select ${project.name}`}
                          className="relative block aspect-[4/3] w-full overflow-hidden rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F5FF]"
                          style={{ background: '#0a0e14' }}
                        >
                          {project.thumbnail ? (
                            <img
                              src={project.thumbnail}
                              alt=""
                              draggable={false}
                              className="absolute inset-0 h-full w-full object-contain p-2"
                              style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.45))' }}
                            />
                          ) : (
                            <span className="absolute inset-0 flex items-center justify-center text-white/25">
                              <ImageIcon size={26} />
                            </span>
                          )}
                          <span className="absolute left-1.5 top-1.5 flex gap-1">
                            {meta?.isCarousel && (
                              <span
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                                style={{ background: 'rgba(13,18,25,0.85)', color: ACCENT, border: '1px solid rgba(0,245,255,0.3)' }}
                              >
                                <Layers size={10} /> {meta.pages}
                              </span>
                            )}
                            {isOpenTab && (
                              <span
                                className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                                style={{ background: 'rgba(13,18,25,0.85)', color: 'rgba(255,255,255,0.8)', border: BORDER }}
                              >
                                {isActive ? 'Active' : 'Open'}
                              </span>
                            )}
                          </span>
                        </button>

                        {/* Quick hover actions */}
                        <div
                          className="absolute right-3.5 top-3.5 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"
                          style={{ opacity: renaming || isBusy ? 1 : undefined }}
                        >
                          <CardAction
                            label="Duplicate"
                            disabled={isBusy}
                            onClick={() => void handleDuplicate(project)}
                            testId={`duplicate-project-${project.id}`}
                          >
                            <Copy size={13} />
                          </CardAction>
                          <CardAction
                            label={renameBlocked ? 'Switch to this tab to rename it' : 'Rename'}
                            disabled={isBusy || renameBlocked}
                            onClick={() => { setSelectedId(project.id); startRename(project); }}
                            testId={`rename-project-${project.id}`}
                          >
                            <Pencil size={13} />
                          </CardAction>
                          <CardAction
                            label={isOpenTab ? 'Close its tab to delete it' : 'Delete'}
                            disabled={isBusy || isOpenTab}
                            danger
                            onClick={() => setDeleteTarget(project)}
                            testId={`delete-project-${project.id}`}
                          >
                            <Trash2 size={13} />
                          </CardAction>
                        </div>

                        <div className="mt-2 min-w-0 px-0.5" onClick={() => setSelectedId(project.id)}>
                          {renaming ? (
                            <div className="flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
                              <Input
                                value={renameDraft}
                                onChange={(event) => setRenameDraft(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    renameSettledRef.current = true;
                                    void commitRename(project);
                                  }
                                  if (event.key === 'Escape') {
                                    renameSettledRef.current = true;
                                    cancelRename();
                                  }
                                }}
                                onBlur={() => {
                                  if (renameSettledRef.current) return;
                                  renameSettledRef.current = true;
                                  void commitRename(project);
                                }}
                                className="h-7 min-w-0 border-white/15 bg-black/30 px-2 text-xs"
                                autoFocus
                                disabled={isBusy}
                                aria-label={`Rename ${project.name}`}
                                data-testid={`input-rename-project-${project.id}`}
                              />
                              <button
                                type="button"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => {
                                  renameSettledRef.current = true;
                                  void commitRename(project);
                                }}
                                className="p-1 text-[#00F5FF]"
                                aria-label="Save project name"
                              >
                                <Check size={13} />
                              </button>
                            </div>
                          ) : (
                            <p className="truncate text-[13px] font-medium text-white" title={project.name}>{project.name}</p>
                          )}
                          <p className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-white/45">
                            <span className="truncate">{project.canvasWidth}×{project.canvasHeight}</span>
                            <span className="flex-shrink-0">{formatDate(project.updatedAt)}</span>
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right preview inspector */}
            <aside
              className="flex w-80 flex-shrink-0 flex-col overflow-y-auto"
              style={{ background: SURFACE_RAISED, borderLeft: BORDER }}
              aria-label="Project details"
              data-testid="project-browser-inspector"
            >
              {selected ? (
                <>
                  <div className="p-4">
                    <div
                      className="flex h-60 items-center justify-center overflow-hidden rounded-xl p-3"
                      style={{ background: '#0a0e14', border: BORDER }}
                    >
                      {selected.thumbnail ? (
                        <img
                          src={selected.thumbnail}
                          alt={`Preview of ${selected.name}`}
                          draggable={false}
                          className="max-h-full max-w-full object-contain"
                          style={{ filter: 'drop-shadow(0 6px 16px rgba(0,0,0,0.55))' }}
                        />
                      ) : (
                        <ImageIcon size={32} className="text-white/25" />
                      )}
                    </div>
                  </div>

                  <div className="px-4">
                    <h3 className="truncate text-sm font-semibold text-white" title={selected.name}>{selected.name}</h3>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {selectedIsActive && <Chip>Active tab</Chip>}
                      {selectedIsOpen && !selectedIsActive && <Chip>Open in a tab</Chip>}
                      {selectedMeta?.isCarousel && <Chip accent>Carousel</Chip>}
                    </div>
                    <dl className="mt-3 space-y-2 text-xs">
                      <Row label="Dimensions" value={`${selected.canvasWidth} × ${selected.canvasHeight} px`} />
                      <Row label="Pages" value={String(selectedMeta?.pages ?? 1)} />
                      <Row label="Last edited" value={formatDateTime(selected.updatedAt)} />
                    </dl>
                  </div>

                  <div className="mt-auto space-y-2 p-4">
                    <button
                      type="button"
                      onClick={() => void handleOpenInNewTab(selected)}
                      disabled={working !== null}
                      className="flex h-10 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50"
                      style={{ background: ACCENT, color: '#05090d' }}
                      data-testid="button-project-open-new-tab"
                    >
                      <FolderOpen size={15} />
                      {working === 'open' ? 'Opening…' : selectedIsOpen ? 'Go to Open Tab' : 'Open in New Tab'}
                    </button>
                    {!selectedIsOpen && !canAddTab && (
                      <p className="text-[11px] leading-snug text-white/45">
                        All tabs are in use, so this will take over the current tab. The design it replaces stays saved.
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleReplaceCurrent(selected)}
                      disabled={working !== null || selectedIsOpen}
                      title={selectedIsOpen ? 'This project already has a tab' : 'Load it into the current tab. The current design is saved first.'}
                      className="flex h-9 w-full items-center justify-center gap-2 rounded-lg text-[13px] font-medium text-white/85 transition-colors hover:bg-white/5 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F5FF] disabled:opacity-40"
                      style={{ border: '1px solid rgba(255,255,255,0.14)' }}
                      data-testid="button-project-replace-current"
                    >
                      <Replace size={14} />
                      {working === 'replace' ? 'Replacing…' : 'Replace Current'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport(selected)}
                      disabled={working !== null}
                      className="flex h-9 w-full items-center justify-center gap-2 rounded-lg text-[13px] font-medium transition-colors hover:bg-[#00F5FF]/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F5FF] disabled:opacity-40"
                      style={{ border: '1px solid rgba(0,245,255,0.3)', color: ACCENT }}
                      data-testid="button-project-export-spx"
                    >
                      <Download size={14} />
                      {working === 'export' ? 'Exporting…' : 'Export .spx'}
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-white/40">
                  <ImageIcon size={26} className="opacity-60" />
                  <p className="text-sm">Select a project to preview it</p>
                </div>
              )}
            </aside>
          </div>

        <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(next) => !next && setDeleteTarget(null)}>
          <AlertDialogContent className="max-w-sm">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete project?</AlertDialogTitle>
              <AlertDialogDescription>
                “{deleteTarget?.name}” will be permanently removed from this device. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={Boolean(busyId)}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  event.preventDefault();
                  void confirmDelete();
                }}
                disabled={Boolean(busyId)}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Delete project
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/* ── small presentational helpers ── */

function CardAction({
  label,
  onClick,
  disabled,
  danger,
  testId,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  testId: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="flex h-7 w-7 items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F5FF] disabled:cursor-not-allowed disabled:opacity-35"
      style={{
        background: 'rgba(13,18,25,0.88)',
        border: BORDER,
        color: danger ? '#ff7b7b' : 'rgba(255,255,255,0.85)',
        backdropFilter: 'blur(6px)',
      }}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

function Chip({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className="rounded-md px-1.5 py-0.5 text-[10px] font-medium"
      style={{
        background: accent ? 'rgba(0,245,255,0.1)' : 'rgba(255,255,255,0.06)',
        color: accent ? ACCENT : 'rgba(255,255,255,0.7)',
        border: accent ? '1px solid rgba(0,245,255,0.3)' : BORDER,
      }}
    >
      {children}
    </span>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-white/45">{label}</dt>
      <dd className="text-right text-white/85">{value}</dd>
    </div>
  );
}

function CenterMessage({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-center text-white/45">
      <ImageIcon size={26} className="opacity-50" />
      <p className="text-sm text-white/70">{title}</p>
      {hint && <p className="text-xs">{hint}</p>}
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-1 rounded-md px-3 py-1.5 text-xs font-medium"
          style={{ border: '1px solid rgba(0,245,255,0.35)', color: ACCENT }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
