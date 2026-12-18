import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CsLogoMark } from '@/components/CyberStudioLogo';
import { APP_CREATOR, APP_CREATOR_NOTE, APP_NAME, APP_TAGLINE, APP_VERSION } from '@/lib/appInfo';

interface AboutSpiexelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function AboutSpiexelDialog({ open, onOpenChange }: AboutSpiexelDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex flex-col items-center gap-0 px-8 py-8 text-center sm:max-w-sm"
        style={{ background: '#0f141c', border: '1px solid rgba(0,245,255,0.22)' }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') event.stopPropagation();
        }}
        data-testid="dialog-about-spiexel"
      >
        <span
          className="flex h-16 w-16 items-center justify-center rounded-2xl"
          style={{ background: 'rgba(0,245,255,0.07)', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.22), 0 0 28px -8px rgba(0,245,255,0.55)' }}
        >
          <CsLogoMark size={36} />
        </span>
        <DialogTitle className="mt-4 text-xl font-semibold tracking-tight">{APP_NAME}</DialogTitle>
        <span
          className="mt-2 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums"
          style={{ background: 'rgba(0,245,255,0.1)', color: '#00F5FF', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.22)' }}
          data-testid="about-version"
        >
          Version {APP_VERSION}
        </span>
        <DialogDescription className="mt-3 text-[13px] leading-relaxed text-slate-300">{APP_TAGLINE}</DialogDescription>
        <div className="mt-5 h-px w-full" style={{ background: 'rgba(255,255,255,0.08)' }} />
        <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Created by</p>
        <p className="mt-1 text-sm font-medium">{APP_CREATOR}</p>
        <p className="mt-1 text-xs text-slate-400">{APP_CREATOR_NOTE}</p>
      </DialogContent>
    </Dialog>
  );
}
