import { useCallback } from 'react';
import localforage from 'localforage';
import { THUMB_VERSION } from '@/lib/thumbnails';

export interface Project {
  id: string;
  name: string;
  canvasJSON: object;
  thumbnail: string;
  canvasWidth: number;
  canvasHeight: number;
  updatedAt: number;
  createdAt?: number;
  /** Project notes / brief. */
  notes?: string;
  /** Resolution generation of `thumbnail`; older/missing values are re-rendered on Home. */
  thumbVersion?: number;
}

const PROJECTS_KEY = 'spiexel_projects';
const ACTIVE_PROJECT_KEY = 'spiexel_active_project';
const OPEN_TABS_KEY = 'spiexel_open_tabs';

/** Desktop document-tab session: which designs are open and in what order. */
export interface OpenTabsSession {
  ids: string[];
  activeId: string | null;
  /** Sequential "Design N" numbers for tabs that still have the default name. */
  ordinals: Record<string, number>;
  /** Per-tab canvas background configuration (gradients are not recoverable from JSON alone). */
  backgrounds: Record<string, unknown>;
}

export async function getOpenTabsSession(): Promise<OpenTabsSession | null> {
  const raw = await localforage.getItem<unknown>(OPEN_TABS_KEY);
  if (!isRecord(raw) || !Array.isArray(raw.ids)) return null;
  const ordinals: Record<string, number> = {};
  if (isRecord(raw.ordinals)) {
    for (const [key, value] of Object.entries(raw.ordinals)) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) ordinals[key] = Math.floor(value);
    }
  }
  return {
    ids: raw.ids.filter((id): id is string => typeof id === 'string' && id.length > 0),
    activeId: typeof raw.activeId === 'string' ? raw.activeId : null,
    ordinals,
    backgrounds: isRecord(raw.backgrounds) ? raw.backgrounds : {},
  };
}

export async function setOpenTabsSession(session: OpenTabsSession): Promise<void> {
  await localforage.setItem(OPEN_TABS_KEY, session);
}

/**
 * Forget which designs were open in the desktop tab bar. Only the open-tabs
 * list is cleared — saved projects are never touched, so everything stays in
 * Recents / "Open Projects…". Per-design canvas backgrounds can optionally be
 * kept (they are keyed by project id and only used when that design reopens).
 */
export async function clearOpenTabsSession(options: { keepBackgrounds?: boolean } = {}): Promise<void> {
  if (options.keepBackgrounds) {
    const existing = await getOpenTabsSession();
    if (existing && Object.keys(existing.backgrounds).length > 0) {
      await setOpenTabsSession({ ids: [], activeId: null, ordinals: {}, backgrounds: existing.backgrounds });
      return;
    }
  }
  await localforage.removeItem(OPEN_TABS_KEY);
}

/** Serialized empty Fabric canvas — same shape the editor uses for "new". */
export function blankCanvasJSON(background = '#ffffff'): object {
  return { version: '7.3.1', objects: [], background };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positive(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Coerce one stored entry into a usable Project, or null when it cannot be
 * recovered (not an object / no id). Missing optional fields get safe
 * fallbacks so one damaged record can never break the project list.
 */
export function normalizeProject(raw: unknown): Project | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) return null;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'Untitled Design';
  return {
    id,
    name,
    canvasJSON: isRecord(raw.canvasJSON) ? raw.canvasJSON : blankCanvasJSON(),
    thumbnail: typeof raw.thumbnail === 'string' ? raw.thumbnail : '',
    canvasWidth: positive(raw.canvasWidth, 1080),
    canvasHeight: positive(raw.canvasHeight, 1080),
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    ...(typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? { createdAt: raw.createdAt } : {}),
    ...(typeof raw.notes === 'string' && raw.notes ? { notes: raw.notes } : {}),
    ...(typeof raw.thumbVersion === 'number' ? { thumbVersion: raw.thumbVersion } : {}),
  };
}

async function getAll(): Promise<Project[]> {
  const data = await localforage.getItem<unknown>(PROJECTS_KEY);
  const seen = new Set<string>();
  const projects: Project[] = [];
  if (Array.isArray(data)) {
    for (const entry of data) {
      const project = normalizeProject(entry);
      if (project && !seen.has(project.id)) {
        seen.add(project.id);
        projects.push(project);
      }
    }
  }
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

async function saveAll(projects: Project[]): Promise<void> {
  await localforage.setItem(PROJECTS_KEY, projects);
}

/** Read-modify-write operations run one at a time so none overwrites another. */
let writes: Promise<unknown> = Promise.resolve();
function queued<T>(task: () => Promise<T>): Promise<T> {
  const next = writes.then(task, task);
  writes = next.catch(() => undefined);
  return next;
}

export function updateProjectNotes(id: string, notes: string): Promise<void> {
  return queued(async () => {
    const projects = await getAll();
    const idx = projects.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Project not found');
    projects[idx] = { ...projects[idx], notes, updatedAt: Date.now() };
    await saveAll(projects);
  });
}

/** Older records have no createdAt; their id embeds the creation time. */
export function projectCreatedAt(project: Project): number | null {
  return project.createdAt ?? (Number(/^proj_(\d{12,})_/.exec(project.id)?.[1]) || null);
}

function newProjectId(): string {
  return `proj_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

/** Return the project that should be restored on the next editor launch. */
export async function getActiveProjectId(): Promise<string | null> {
  return (await localforage.getItem<string>(ACTIVE_PROJECT_KEY)) || null;
}

/** Persist the current project selection separately from the project records. */
export async function setActiveProjectId(id: string | null): Promise<void> {
  if (id) {
    await localforage.setItem(ACTIVE_PROJECT_KEY, id);
  } else {
    await localforage.removeItem(ACTIVE_PROJECT_KEY);
  }
}

/** List every saved project (newest first). Damaged entries are skipped. Throws if storage cannot be read. */
export async function listAllProjects(): Promise<Project[]> {
  return getAll();
}

/** Load a single project by ID without requiring the hook. */
export async function loadProjectById(id: string): Promise<Project | null> {
  await writes;
  const projects = await getAll();
  return projects.find((p) => p.id === id) ?? null;
}

/** Create and persist a brand-new project record and make it the active project. */
export async function createProject(input: {
  name: string;
  canvasJSON: object;
  thumbnail: string;
  canvasWidth: number;
  canvasHeight: number;
  notes?: string;
}): Promise<Project> {
  const projects = await getAll();
  const project: Project = { id: newProjectId(), ...input, createdAt: Date.now(), updatedAt: Date.now() };
  projects.unshift(project);
  await saveAll(projects);
  await setActiveProjectId(project.id);
  return project;
}

/**
 * Swap in a re-rendered thumbnail without touching name, content or `updatedAt`
 * (so Recents order is unchanged). No-op if the project no longer exists.
 */
export async function updateProjectThumbnail(id: string, thumbnail: string): Promise<void> {
  const projects = await getAll();
  const idx = projects.findIndex((p) => p.id === id);
  if (idx < 0) return;
  projects[idx] = { ...projects[idx], thumbnail, thumbVersion: THUMB_VERSION };
  await saveAll(projects);
}

/** Remove every saved project and the active-project pointer. */
export async function clearAllProjects(): Promise<void> {
  await localforage.removeItem(PROJECTS_KEY);
  await localforage.removeItem(ACTIVE_PROJECT_KEY);
  await localforage.removeItem(OPEN_TABS_KEY);
}

/**
 * Drops every cached raster preview (thumbnail) while keeping all designs,
 * names, pages and ordering untouched. Vector (SVG) starter previews are tiny
 * and kept. Home rebuilds the cleared previews in the background.
 * Returns the approximate number of bytes released.
 */
export async function clearThumbnailCache(): Promise<number> {
  const projects = await getAll();
  let freed = 0;
  const next = projects.map((project) => {
    if (!project.thumbnail || project.thumbnail.startsWith('data:image/svg')) return project;
    freed += project.thumbnail.length;
    const { thumbVersion: _omit, ...rest } = project;
    void _omit;
    return { ...rest, thumbnail: '' };
  });
  if (freed > 0) await saveAll(next);
  return freed;
}

/** Duplicate a project — saves a copy with "(Copy)" suffix and a new ID. */
export async function duplicateProject(project: Project): Promise<Project> {
  const projects = await getAll();
  const copy: Project = {
    ...project,
    id: newProjectId(),
    name: `${project.name} (Copy)`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  projects.unshift(copy);
  await saveAll(projects);
  return copy;
}

/** Delete a project by ID without requiring the hook. */
export async function deleteProjectById(id: string): Promise<void> {
  const projects = await getAll();
  await saveAll(projects.filter((p) => p.id !== id));
  if (await getActiveProjectId() === id) await setActiveProjectId(null);
}

/** Rename a project by ID without requiring the hook. */
export function renameProjectById(id: string, newName: string): Promise<void> {
  return queued(async () => {
    const projects = await getAll();
    const idx = projects.findIndex((p) => p.id === id);
    if (idx >= 0) {
      projects[idx] = { ...projects[idx], name: newName, updatedAt: Date.now() };
      await saveAll(projects);
    }
  });
}

export function useProjects() {
  const listProjects = useCallback(async (): Promise<Project[]> => {
    return getAll();
  }, []);

  const saveProject = useCallback(
    async (
      id: string | null,
      name: string,
      canvasJSON: object,
      thumbnail: string,
      canvasWidth: number,
      canvasHeight: number
    ): Promise<Project> => queued(async () => {
      const projects = await getAll();
      const projectId = id || newProjectId();
      const existing = projects.findIndex((p) => p.id === projectId);
      const previous = existing >= 0 ? projects[existing] : null;
      const createdAt = previous ? projectCreatedAt(previous) : Date.now();
      const project: Project = {
        ...(createdAt ? { createdAt } : {}),
        ...(previous?.notes ? { notes: previous.notes } : {}),
        id: projectId,
        name,
        canvasJSON,
        thumbnail,
        canvasWidth,
        canvasHeight,
        updatedAt: Date.now(),
        thumbVersion: THUMB_VERSION,
      };
      if (existing >= 0) {
        projects[existing] = project;
      } else {
        projects.unshift(project);
      }
      await saveAll(projects);
      await setActiveProjectId(projectId);
      return project;
    }),
    []
  );

  const loadProject = useCallback(async (id: string): Promise<Project | null> => {
    const projects = await getAll();
    return projects.find((p) => p.id === id) || null;
  }, []);

  const deleteProject = useCallback(async (id: string): Promise<void> => {
    await deleteProjectById(id);
  }, []);

  const renameProject = useCallback(async (id: string, newName: string): Promise<void> => {
    await renameProjectById(id, newName);
  }, []);

  const duplicateProjectRecord = useCallback(async (project: Project): Promise<Project> => {
    return duplicateProject(project);
  }, []);

  return { listProjects, saveProject, loadProject, deleteProject, renameProject, duplicateProject: duplicateProjectRecord };
}
