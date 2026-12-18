import { Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { WHATS_NEW } from '@/data/whatsNew';
import { APP_VERSION } from '@/lib/appInfo';

interface WhatsNewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function WhatsNewDialog({ open, onOpenChange }: WhatsNewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[min(85dvh,640px)] overflow-y-auto sm:max-w-lg"
        style={{ background: '#0f141c', border: '1px solid rgba(0,245,255,0.22)' }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') event.stopPropagation();
        }}
        data-testid="dialog-whats-new"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles size={16} style={{ color: '#00F5FF' }} />
            What’s New in Spiexel
            <span
              className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums"
              style={{ background: 'rgba(0,245,255,0.1)', color: '#00F5FF', boxShadow: 'inset 0 0 0 1px rgba(0,245,255,0.22)' }}
            >
              v{APP_VERSION}
            </span>
          </DialogTitle>
          <DialogDescription className="text-xs">The latest features added to the studio.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {WHATS_NEW.map((item) => (
            <li
              key={item.title}
              className="rounded-xl px-3.5 py-2.5"
              style={{ background: '#161B22', border: '1px solid rgba(255,255,255,0.06)' }}
            >
              <p className="text-[13px] font-semibold" style={{ color: '#00F5FF' }}>{item.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{item.description}</p>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
