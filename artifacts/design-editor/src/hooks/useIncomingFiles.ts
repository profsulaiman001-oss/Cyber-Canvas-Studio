import { useCallback, useEffect, useRef } from 'react';
import { createProject, type Project } from '@/hooks/useProjects';
import { useToast } from '@/hooks/use-toast';
import { subscribeIncomingFiles, type IncomingFile } from '@/lib/incomingFiles';
import { preparePhotoDesign, prepareSpxDesign, type PreparedDesign } from '@/lib/incomingProject';
import { useEditor, type CanvasBgConfig } from '@/store/editorStore';

/** Provided by the mounted editor. Resolves false if it is busy right now. */
export type DesignOpener = (design: PreparedDesign) => Promise<boolean>;

type OpenFromHome = (
  project: Project,
  options: { isNew: boolean },
  canvasBg?: Partial<CanvasBgConfig> | null,
) => Promise<void>;

const RETRY_MS = 500;
const MAX_RETRIES = 20;

/**
 * Opens files sent by the OS, one at a time. On Home a project is created and the
 * editor is launched; in the editor it saves the open design and swaps safely.
 * Returns the callback the editor uses to register itself.
 */
export function useIncomingFiles(view: 'home' | 'editor', openFromHome: OpenFromHome) {
  const { dispatch } = useEditor();
  const { toast } = useToast();

  const queueRef = useRef<IncomingFile[]>([]);
  const preparedRef = useRef<PreparedDesign | null>(null);
  const openerRef = useRef<DesignOpener | null>(null);
  const runningRef = useRef(false);
  /** Home has launched the editor but it has not registered yet. */
  const launchingRef = useRef(false);
  const retriesRef = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;
  const openFromHomeRef = useRef(openFromHome);
  openFromHomeRef.current = openFromHome;

  const pump = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      while (preparedRef.current || queueRef.current.length) {
        if (!preparedRef.current) {
          const file = queueRef.current.shift()!;
          try {
            if (file.kind === 'error') throw new Error(file.error);
            const bytes = await file.read();
            preparedRef.current = file.kind === 'spx'
              ? await prepareSpxDesign(bytes)
              : await preparePhotoDesign(bytes, file.name, file.mimeType);
          } catch (error) {
            toast({
              title: 'Couldn’t open the file',
              description: error instanceof Error ? error.message : 'Something went wrong.',
              variant: 'destructive',
            });
            continue;
          }
        }

        const design: PreparedDesign = preparedRef.current;
        try {
          if (openerRef.current) {
            if (!(await openerRef.current(design))) {
              // Busy (e.g. exporting): keep the design and try again shortly.
              retriesRef.current += 1;
              if (retriesRef.current > MAX_RETRIES) throw new Error('The editor is busy. Please try again.');
              setTimeout(() => { void pump(); }, RETRY_MS);
              return;
            }
          } else if (viewRef.current === 'home' && !launchingRef.current) {
            design.fonts.forEach((name) => dispatch({ type: 'ADD_CUSTOM_FONT', payload: name }));
            const project = await createProject({
              notes: design.notes,
              name: design.name,
              canvasJSON: design.canvasJSON,
              thumbnail: design.thumbnail,
              canvasWidth: design.width,
              canvasHeight: design.height,
            });
            launchingRef.current = true;
            await openFromHomeRef.current(project, { isNew: true }, design.canvasBg);
          } else {
            return; // the editor is still loading; registering resumes the queue
          }
          toast({ title: 'Opened in Spiexel', description: `"${design.name}" is ready to edit.` });
        } catch (error) {
          toast({
            title: 'Couldn’t open the file',
            description: error instanceof Error ? error.message : 'Something went wrong.',
            variant: 'destructive',
          });
        }
        preparedRef.current = null;
        retriesRef.current = 0;
      }
    } finally {
      runningRef.current = false;
    }
  }, [dispatch, toast]);

  useEffect(() => subscribeIncomingFiles((files) => {
    queueRef.current.push(...files);
    void pump();
  }), [pump]);

  return useCallback((opener: DesignOpener | null) => {
    openerRef.current = opener;
    launchingRef.current = false;
    // Next tick: let a running pass finish before starting another.
    if (opener) setTimeout(() => { void pump(); }, 0);
  }, [pump]);
}
