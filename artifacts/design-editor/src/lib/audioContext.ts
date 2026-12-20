/** The app's single shared Web Audio context (Animation Phase 4A). */

let sharedContext: AudioContext | null = null;

/** One lazily created context for the whole app (browsers cap how many may exist). */
export function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedContext && sharedContext.state !== 'closed') return sharedContext;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedContext = new Ctor();
  } catch {
    sharedContext = null;
  }
  return sharedContext;
}

/** Autoplay policies start a context suspended; call from a user gesture (Play, file pick, Export). */
export async function resumeAudioContext(): Promise<AudioContext | null> {
  const ctx = getAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    try { await ctx.resume(); } catch { /* the next gesture retries */ }
  }
  return ctx;
}
