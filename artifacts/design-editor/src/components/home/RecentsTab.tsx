import { useMemo, useState } from 'react';
import { Clock, Copy, FolderOpen, MoreVertical, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { duplicateProject, deleteProjectById, renameProjectById, type Project } from '@/hooks/useProjects';
import { useToast } from '@/hooks/use-toast';
import { EmptyState, HOME_COLORS, ProjectCard } from './shared';

interface RecentsTabProps {
  projects: Project[];
  status: 'loading' | 'ready' | 'error';
  isDesktop: boolean;
  busy: boolean;
  onRefresh: () => Promise<void> | void;
  onOpenProject: (project: Project) => void;
  onCreateNew: () => void;
}

export default function RecentsTab({ projects, status, isDesktop, busy, onRefresh, onOpenProject, onCreateNew }: RecentsTabProps) {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [renameTarget, setRenameTarget] = useState<Project | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [working, setWorking] = useState(false);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q ? projects.filter((p) => p.name.toLocaleLowerCase().includes(q)) : projects;
  }, [projects, query]);

  const runAction = async (action: () => Promise<void>, failureTitle: string) => {
    setWorking(true);
    try {
      await action();
      await onRefresh();
    } catch {
      toast({ title: failureTitle, description: 'Local storage could not be updated. Please try again.', variant: 'destructive' });
    } finally {
      setWorking(false);
    }
  };

  const handleDuplicate = (project: Project) =>
    runAction(async () => {
      const copy = await duplicateProject(project);
      toast({ title: 'Project duplicated', description: `“${copy.name}” was created.` });
    }, 'Duplicate failed');

  const commitRename = async () => {
    const target = renameTarget;
    const next = renameDraft.trim();
    if (!target) return;
    if (!next || next === target.name) { setRenameTarget(null); return; }
    setRenameTarget(null);
    await runAction(async () => {
      await renameProjectById(target.id, next);
      toast({ title: 'Project renamed', description: `Now called “${next}”.` });
    }, 'Rename failed');
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleteTarget(null);
    await runAction(async () => {
      await deleteProjectById(target.id);
      toast({ title: 'Project deleted', description: `“${target.name}” was removed from this device.` });
    }, 'Delete failed');
  };

  if (status === 'error') {
    return (
      <EmptyState
        icon={<Clock size={20} />}
        title="Couldn’t read saved projects"
        body="Local storage isn’t available right now. Your data hasn’t been changed."
        action={<Button variant="outline" onClick={() => void onRefresh()}>Try again</Button>}
      />
    );
  }

  const menuFor = (project: Project) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors active:bg-white/10"
          style={{ color: HOME_COLORS.muted }}
          aria-label={`Actions for ${project.name}`}
          data-testid={`button-project-menu-${project.id}`}
          disabled={working}
        >
          <MoreVertical size={17} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[170px]">
        <DropdownMenuItem onSelect={() => onOpenProject(project)} data-testid="action-open">
          <FolderOpen size={14} className="mr-2" /> Open
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void handleDuplicate(project)} data-testid="action-duplicate">
          <Copy size={14} className="mr-2" /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => { setRenameDraft(project.name); setRenameTarget(project); }} data-testid="action-rename">
          <Pencil size={14} className="mr-2" /> Rename
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setDeleteTarget(project)} className="text-red-400 focus:text-red-400" data-testid="action-delete">
          <Trash2 size={14} className="mr-2" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-4">
      {projects.length > 0 && (
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: HOME_COLORS.muted }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${projects.length} project${projects.length === 1 ? '' : 's'}`}
            className="h-11 w-full rounded-xl pl-9 pr-9 text-base outline-none focus:ring-1"
            style={{
              background: HOME_COLORS.panel,
              border: `1px solid ${HOME_COLORS.borderSoft}`,
              color: '#fff',
              '--tw-ring-color': HOME_COLORS.accent,
            } as React.CSSProperties}
            aria-label="Search projects"
            data-testid="input-recents-search"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md" style={{ color: HOME_COLORS.muted }} aria-label="Clear search">
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {status === 'loading' ? (
        <p className="py-10 text-center text-xs" style={{ color: HOME_COLORS.muted }}>Loading projects…</p>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<Clock size={20} />}
          title="No saved projects"
          body="Designs you create are saved here automatically, even offline."
          action={
            <Button onClick={onCreateNew} className="gap-1.5" style={{ background: HOME_COLORS.accent, color: HOME_COLORS.bg }}>
              <Plus size={16} /> New design
            </Button>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState icon={<Search size={20} />} title="No matches" body={`No project is named like “${query.trim()}”.`} />
      ) : (
        <div className="grid gap-3" style={{ gridTemplateColumns: isDesktop ? 'repeat(auto-fill, minmax(200px, 1fr))' : 'repeat(2, minmax(0, 1fr))' }}>
          {visible.map((project) => (
            <ProjectCard key={project.id} project={project} onOpen={() => onOpenProject(project)} menu={menuFor(project)} disabled={busy || working} />
          ))}
        </div>
      )}

      <Dialog open={renameTarget !== null} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Rename project</DialogTitle>
          </DialogHeader>
          <Input
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void commitRename(); }}
            maxLength={80}
            autoFocus
            className="text-base"
            data-testid="input-rename-project"
            aria-label="Project name"
          />
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button onClick={() => void commitRename()} disabled={!renameDraft.trim()} data-testid="button-confirm-rename">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this project?</AlertDialogTitle>
            <AlertDialogDescription>
              “{deleteTarget?.name}” will be permanently removed from this device. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()} className="bg-red-600 text-white hover:bg-red-700" data-testid="button-confirm-delete">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
