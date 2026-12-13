import { useCallback, useRef, useState } from 'react';

/**
 * Creator profile: who the designer is. Stored only on this device.
 * The (potentially large) avatar lives under its own key so typing a name
 * never rewrites the image.
 */
const PROFILE_KEY = 'spiexel_creator_profile';
const AVATAR_KEY = 'spiexel_creator_avatar';

export const MAX_NAME_LENGTH = 40;
export const MAX_STUDIO_LENGTH = 48;
const MAX_AVATAR_CHARS = 600_000;

export interface CreatorProfile {
  displayName: string;
  studioName: string;
  /** Square `data:image/...` URL, or '' when no photo is set. */
  avatar: string;
}

export const EMPTY_PROFILE: CreatorProfile = { displayName: '', studioName: '', avatar: '' };

function readProfile(): CreatorProfile {
  const profile = { ...EMPTY_PROFILE };
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null') as Record<string, unknown> | null;
    if (raw && typeof raw === 'object') {
      if (typeof raw.displayName === 'string') profile.displayName = raw.displayName.slice(0, MAX_NAME_LENGTH);
      if (typeof raw.studioName === 'string') profile.studioName = raw.studioName.slice(0, MAX_STUDIO_LENGTH);
    }
  } catch { /* corrupt entry → empty profile */ }
  try {
    const avatar = localStorage.getItem(AVATAR_KEY);
    if (avatar && avatar.startsWith('data:image/') && avatar.length <= MAX_AVATAR_CHARS) profile.avatar = avatar;
  } catch { /* storage blocked */ }
  return profile;
}

/** Returns false when the browser refused the write (storage full / blocked). */
function writeProfile(profile: CreatorProfile): boolean {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ displayName: profile.displayName, studioName: profile.studioName }));
    if (profile.avatar) localStorage.setItem(AVATAR_KEY, profile.avatar);
    else localStorage.removeItem(AVATAR_KEY);
    return true;
  } catch {
    return false;
  }
}

export function loadCreatorProfile(): CreatorProfile {
  return readProfile();
}

/** Name details attached to exported `.spx` files. Undefined when the profile is empty. */
export function getCreatorAuthor(): { name?: string; studio?: string } | undefined {
  const { displayName, studioName } = readProfile();
  const name = displayName.trim();
  const studio = studioName.trim();
  if (!name && !studio) return undefined;
  return { ...(name ? { name } : {}), ...(studio ? { studio } : {}) };
}

export function useCreatorProfile() {
  const [profile, setProfile] = useState<CreatorProfile>(readProfile);
  const latest = useRef(profile);

  /** Returns false when the change could not be saved to this device. */
  const update = useCallback((patch: Partial<CreatorProfile>): boolean => {
    const current = latest.current;
    const next: CreatorProfile = {
      displayName: (patch.displayName ?? current.displayName).slice(0, MAX_NAME_LENGTH),
      studioName: (patch.studioName ?? current.studioName).slice(0, MAX_STUDIO_LENGTH),
      avatar: patch.avatar ?? current.avatar,
    };
    if (!writeProfile(next)) return false;
    latest.current = next;
    setProfile(next);
    return true;
  }, []);

  return { profile, update };
}

function decodeImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image can’t be opened. Try a JPEG or PNG.'));
    img.src = url;
  });
}

/** Centre-crops a picked image to a crisp square and returns it as a compact data URL. */
export async function fileToAvatarDataUrl(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  const url = URL.createObjectURL(file);
  try {
    const img = await decodeImage(url);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const side = Math.min(w, h);
    if (!side) throw new Error('This image can’t be opened. Try a JPEG or PNG.');
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing isn’t available on this device.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    // WEBP keeps transparency at a small size; browsers without it return PNG.
    let out = canvas.toDataURL('image/webp', 0.88);
    if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/png');
    if (out.length > MAX_AVATAR_CHARS) throw new Error('That image is too detailed to store. Try a simpler one.');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One or two initials for the monogram fallback. */
export function monogram(profile: Pick<CreatorProfile, 'displayName' | 'studioName'>): string {
  const source = profile.displayName.trim() || profile.studioName.trim();
  if (!source) return 'S';
  const parts = source.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2);
  return letters.toUpperCase();
}
