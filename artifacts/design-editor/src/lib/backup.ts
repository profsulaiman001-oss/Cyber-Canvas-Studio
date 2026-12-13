/**
 * Whole-library backup for Settings → Projects, Auto-Save & Storage.
 *
 *  - export: every saved design is packed with the regular `.spx` engine and the
 *    results are bundled into one ZIP (`Spiexel-Backup-YYYY-MM-DD.zip`).
 *  - import: accepts single `.spx` files, several at once, or a backup ZIP.
 *    Imported designs are always added as new projects; nothing is overwritten.
 */
import localforage from 'localforage';
import { FONTS_STORE_KEY, type StoredFont } from '@/components/editor/FontUploader';
import { getActiveProjectId, createProject, listAllProjects, setActiveProjectId } from '@/hooks/useProjects';
import { getCreatorAuthor } from '@/lib/creatorProfile';
import { prepareSpxDesign } from '@/lib/incomingProject';
import { saveExportedFile } from '@/lib/saveExportedFile';
import type { CanvasBgConfig } from '@/store/editorStore';
import { buildSpx, sanitizeSpxName } from '@/utils/spxProject';

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const BASE_BG: CanvasBgConfig = {
  type: 'solid',
  color: '#ffffff',
  gradientType: 'linear',
  gradientStops: [{ offset: 0, color: '#00F5FF' }, { offset: 1, color: '#0066FF' }],
  gradientAngle: 0,
  gradientOrigin: { x: 0.5, y: 0.5 },
  radialRadius: 540,
};

/** Describe a stored canvas background (string colour / Fabric gradient / none) as an editor config. */
function backgroundConfig(painted: unknown): CanvasBgConfig {
  if (typeof painted === 'string') return painted ? { ...BASE_BG, type: 'solid', color: painted } : { ...BASE_BG, type: 'transparent' };
  if (painted == null) return { ...BASE_BG, type: 'transparent' };
  if (isRecord(painted) && (painted.type === 'linear' || painted.type === 'radial') && isRecord(painted.coords) && Array.isArray(painted.colorStops)) {
    const { x1, y1, x2, y2, r2 } = painted.coords as { x1: number; y1: number; x2: number; y2: number; r2?: number };
    return {
      ...BASE_BG,
      type: 'gradient',
      gradientType: painted.type,
      gradientStops: (painted.colorStops as { offset: number; color: string }[]).map(({ offset, color }) => ({ offset, color })),
      gradientAngle: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
      radialRadius: r2 ?? BASE_BG.radialRadius,
    };
  }
  return BASE_BG;
}

function stamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface BackupExportResult {
  packed: number;
  skipped: string[];
  outcome: 'download' | 'share';
}

/** Packs every saved design into one ZIP and hands it to the platform save / share flow. */
export async function exportAllProjects(onProgress?: (done: number, total: number) => void): Promise<BackupExportResult> {
  const projects = await listAllProjects();
  if (projects.length === 0) throw new Error('There are no saved designs to back up yet.');

  const fonts = (await localforage.getItem<StoredFont[]>(FONTS_STORE_KEY)) || [];
  const author = getCreatorAuthor();
  const JSZip = (await import('jszip')).default;
  const archive = new JSZip();
  const used = new Set<string>();
  const skipped: string[] = [];
  let packed = 0;

  for (const [index, project] of projects.entries()) {
    onProgress?.(index, projects.length);
    try {
      const canvasData = project.canvasJSON as Json;
      const bytes = await buildSpx({
        name: project.name,
        width: project.canvasWidth,
        height: project.canvasHeight,
        background: backgroundConfig(canvasData.background),
        canvasData,
        // buildSpx stores the preview as base64 PNG/JPEG; vector (SVG) or empty previews are
        // left out and rebuilt on import.
        previewDataUrl: /^data:image\/(png|jpe?g|webp);base64,/i.test(project.thumbnail) ? project.thumbnail : '',
        fonts,
        author,
      });
      let base = sanitizeSpxName(project.name);
      for (let n = 2; used.has(base.toLowerCase()); n += 1) base = `${sanitizeSpxName(project.name)} (${n})`;
      used.add(base.toLowerCase());
      archive.file(`${base}.spx`, bytes);
      packed += 1;
    } catch {
      skipped.push(project.name);
    }
    // Let the UI breathe between large designs.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  onProgress?.(projects.length, projects.length);
  if (packed === 0) throw new Error('None of the saved designs could be packaged.');

  // .spx files are already compressed, so the outer archive just stores them.
  const zip = await archive.generateAsync({ type: 'uint8array', compression: 'STORE' });
  const outcome = await saveExportedFile(zip, `Spiexel-Backup-${stamp()}.zip`, 'application/zip');
  return { packed, skipped, outcome };
}

export interface BackupImportResult {
  imported: number;
  failed: { name: string; reason: string }[];
}

async function collectSpxFiles(file: File): Promise<{ name: string; bytes: Uint8Array }[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const JSZip = (await import('jszip')).default;
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>> | null = null;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    zip = null; // not a ZIP at all — let the .spx reader report it
  }
  // A single .spx is itself a ZIP that holds project.json; a backup is a ZIP of .spx files.
  if (zip && !zip.file('project.json')) {
    const entries = Object.values(zip.files).filter((entry) => !entry.dir && /\.spx$/i.test(entry.name));
    if (entries.length > 0) {
      const out: { name: string; bytes: Uint8Array }[] = [];
      for (const entry of entries) out.push({ name: entry.name.split('/').pop() || entry.name, bytes: await entry.async('uint8array') });
      return out;
    }
  }
  return [{ name: file.name, bytes }];
}

/** Imports `.spx` files / backup ZIPs as new designs. One bad file never stops the rest. */
export async function importProjectFiles(
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<BackupImportResult> {
  const failed: BackupImportResult['failed'] = [];
  let imported = 0;
  // Storing a project makes it the "active" one; importing must not change what reopens next.
  const previousActive = await getActiveProjectId();

  try {
    const queue: { name: string; bytes: Uint8Array }[] = [];
    for (const file of files) {
      try {
        queue.push(...(await collectSpxFiles(file)));
      } catch (error) {
        failed.push({ name: file.name, reason: error instanceof Error ? error.message : 'Could not be read.' });
      }
    }
    for (const [index, item] of queue.entries()) {
      onProgress?.(index, queue.length);
      try {
        const design = await prepareSpxDesign(item.bytes);
        await createProject({
          name: design.name,
          canvasJSON: design.canvasJSON,
          thumbnail: design.thumbnail,
          canvasWidth: design.width,
          canvasHeight: design.height,
        });
        imported += 1;
      } catch (error) {
        failed.push({ name: item.name, reason: error instanceof Error ? error.message : 'Could not be imported.' });
      }
    }
    onProgress?.(queue.length, queue.length);
  } finally {
    await setActiveProjectId(previousActive).catch(() => undefined);
  }
  return { imported, failed };
}

export interface StorageSnapshot {
  /** Browser-reported usage for this origin (all Spiexel data), if available. */
  used: number | null;
  quota: number | null;
  /** Estimated bytes used by cached project previews. */
  thumbBytes: number;
  /** Estimated bytes used by design data (layers, embedded images). */
  designBytes: number;
  persisted: boolean | null;
}

/** Estimate how much space Spiexel uses on this device. Never throws. */
export async function measureStorage(
  projects: { thumbnail: string; canvasJSON: object }[],
  isCancelled: () => boolean = () => false,
): Promise<StorageSnapshot> {
  let used: number | null = null;
  let quota: number | null = null;
  let persisted: boolean | null = null;
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (estimate && typeof estimate.usage === 'number') {
      used = estimate.usage;
      quota = typeof estimate.quota === 'number' && estimate.quota > 0 ? estimate.quota : null;
    }
  } catch { /* not reported */ }
  try {
    persisted = (await navigator.storage?.persisted?.()) ?? null;
  } catch { /* unknown */ }

  let thumbBytes = 0;
  let designBytes = 0;
  for (const project of projects) {
    if (isCancelled()) break;
    // Vector (SVG) starter previews are tiny and are never cleared, so they aren't counted.
    if (!project.thumbnail.startsWith('data:image/svg')) thumbBytes += project.thumbnail.length;
    try { designBytes += JSON.stringify(project.canvasJSON).length; } catch { /* skip */ }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return { used, quota, thumbBytes, designBytes, persisted };
}
