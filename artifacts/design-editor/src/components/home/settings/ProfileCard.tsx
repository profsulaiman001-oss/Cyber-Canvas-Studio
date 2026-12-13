import { useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  MAX_NAME_LENGTH,
  MAX_STUDIO_LENGTH,
  fileToAvatarDataUrl,
  monogram,
  type CreatorProfile,
} from '@/lib/creatorProfile';
import { haptic } from '@/lib/haptics';
import { HOME_COLORS, panelStyle } from '../shared';
import { insetStyle } from './ui';

interface ProfileCardProps {
  profile: CreatorProfile;
  onChange: (patch: Partial<CreatorProfile>) => boolean;
}

const inputClass = 'h-11 rounded-xl border-0 px-3.5 text-base text-white placeholder:text-white/30 focus-visible:ring-1';

/** Hero card: studio logo / photo, display name and studio (brand) name. */
export default function ProfileCard({ profile, onChange }: ProfileCardProps) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const avatar = await fileToAvatarDataUrl(file);
      if (!onChange({ avatar })) throw new Error('Not enough local storage to save this photo.');
      haptic('light');
    } catch (error) {
      toast({
        title: 'Couldn’t set photo',
        description: error instanceof Error ? error.message : 'Please try a different image.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const hasName = Boolean(profile.displayName.trim() || profile.studioName.trim());

  return (
    <section
      className="relative min-w-0 overflow-hidden rounded-[22px] p-5 md:p-6"
      style={{
        ...panelStyle,
        background: `radial-gradient(120% 90% at 0% 0%, rgba(0,245,255,0.09) 0%, rgba(0,245,255,0) 55%), linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0) 40%), ${HOME_COLORS.panel}`,
        border: `1px solid ${HOME_COLORS.border}`,
      }}
      data-testid="settings-profile"
    >
      <div className="pointer-events-none absolute inset-x-6 top-0 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(0,245,255,0.6), transparent)' }} />

      <div className="flex flex-col gap-5 md:flex-row md:items-center md:gap-7">
        <div className="flex items-center gap-4 md:flex-col md:gap-3">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="group relative h-[88px] w-[88px] shrink-0 rounded-[26px] outline-none transition-transform active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-[#00F5FF]/60 md:h-[104px] md:w-[104px] md:rounded-[30px]"
            style={{ boxShadow: '0 0 0 1px rgba(0,245,255,0.35), 0 0 30px -8px rgba(0,245,255,0.45), 0 14px 28px -12px rgba(0,0,0,0.8)' }}
            aria-label={profile.avatar ? 'Change profile photo' : 'Add profile photo'}
            data-testid="profile-avatar-button"
          >
            <span className="absolute inset-0 overflow-hidden rounded-[inherit]">
              {profile.avatar ? (
                <img src={profile.avatar} alt="" draggable={false} className="h-full w-full object-cover" />
              ) : (
                <span
                  className="flex h-full w-full items-center justify-center text-[32px] font-semibold tracking-tight md:text-[38px]"
                  style={{ background: 'linear-gradient(145deg, #0e2a33 0%, #0b1a24 55%, #101524 100%)', color: HOME_COLORS.accent }}
                >
                  {monogram(profile)}
                </span>
              )}
            </span>
            <span
              className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full"
              style={{ background: HOME_COLORS.accent, color: '#04141a', boxShadow: `0 0 0 3px ${HOME_COLORS.panel}, 0 4px 10px rgba(0,0,0,0.5)` }}
            >
              <Camera size={15} />
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => void pick(event.target.files?.[0])}
            data-testid="profile-avatar-input"
          />
          <div className="min-w-0 md:text-center">
            <p className="truncate text-[15px] font-semibold leading-tight md:max-w-[140px]" style={{ color: HOME_COLORS.text }}>
              {profile.displayName.trim() || 'Your name'}
            </p>
            <p className="mt-0.5 truncate text-[12px] md:max-w-[140px]" style={{ color: HOME_COLORS.muted }}>
              {profile.studioName.trim() || 'Studio / brand'}
            </p>
            {profile.avatar && (
              <button
                type="button"
                onClick={() => { onChange({ avatar: '' }); haptic('light'); }}
                className="mt-1.5 inline-flex min-h-[28px] items-center gap-1 text-[11.5px] font-medium"
                style={{ color: HOME_COLORS.muted }}
              >
                <Trash2 size={12} /> Remove photo
              </button>
            )}
          </div>
        </div>

        <div className="grid min-w-0 flex-1 gap-4 md:grid-cols-2">
          <label className="block min-w-0">
            <span className="mb-2 block text-[12px] font-medium" style={{ color: HOME_COLORS.muted }}>Display name</span>
            <Input
              value={profile.displayName}
              maxLength={MAX_NAME_LENGTH}
              onChange={(event) => onChange({ displayName: event.target.value })}
              placeholder="e.g. Amina Yusuf"
              autoComplete="name"
              className={inputClass}
              style={{ ...insetStyle, '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
              data-testid="profile-display-name"
            />
          </label>
          <label className="block min-w-0">
            <span className="mb-2 block text-[12px] font-medium" style={{ color: HOME_COLORS.muted }}>Studio / brand <span className="opacity-70">(optional)</span></span>
            <Input
              value={profile.studioName}
              maxLength={MAX_STUDIO_LENGTH}
              onChange={(event) => onChange({ studioName: event.target.value })}
              placeholder="e.g. Pixel Forge Studio"
              autoComplete="organization"
              className={inputClass}
              style={{ ...insetStyle, '--tw-ring-color': HOME_COLORS.accent } as React.CSSProperties}
              data-testid="profile-studio-name"
            />
          </label>
          <p className="text-[11.5px] leading-snug md:col-span-2" style={{ color: HOME_COLORS.muted }}>
            {hasName ? 'Added as the author when you export .spx projects.' : 'Saved on this device only. Add a name to credit your .spx projects.'}
          </p>
        </div>
      </div>
    </section>
  );
}
