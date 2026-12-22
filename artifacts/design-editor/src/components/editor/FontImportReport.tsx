import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getFontImportState, setFontImportState, subscribeFontImport } from '@/lib/fontImport';

/** Per-file summary shown when any font in a batch fails. Mounted once, app-wide. */
export default function FontImportReport() {
  const { report, retry } = useSyncExternalStore(subscribeFontImport, getFontImportState);
  if (!report) return null;

  const failed = report.filter((r) => r.status === 'failed');
  const imported = report.filter((r) => r.status === 'imported').length;
  const duplicates = report.filter((r) => r.status === 'duplicate').length;
  const close = () => setFontImportState({ report: null, retry: null });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="z-[200] w-[calc(100vw-2rem)] max-w-md rounded-xl">
        <DialogHeader>
          <DialogTitle>Font import finished</DialogTitle>
          <DialogDescription>
            {imported} imported, {failed.length} failed
            {duplicates > 0 ? `, ${duplicates} already installed` : ''}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-[45vh] space-y-2 overflow-y-auto text-xs" data-testid="list-font-failures">
          {failed.map((r, i) => (
            <li key={i}>
              <div className="break-all font-medium">{r.file.name}</div>
              <div className="text-muted-foreground">{r.reason}</div>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>Close</Button>
          <Button type="button" onClick={() => retry?.()} data-testid="button-retry-fonts">Retry failed</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
