/** The PC this phone last received from, for the one-tap Reconnect chip. */
import { handoffHttpUrl, parseHandoff, type HandoffTarget } from '@/lib/handoff';

const KEY = 'spiexel_last_pc';

export type LastPc = HandoffTarget & { savedAt: number };

export function readLastPc(): LastPc | null {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<LastPc> | null;
    if (!stored || typeof stored.savedAt !== 'number') return null;
    // Re-validate: only well-formed local network addresses are ever offered.
    const target = parseHandoff(handoffHttpUrl(stored as HandoffTarget));
    return target ? { ...target, savedAt: stored.savedAt } : null;
  } catch {
    return null;
  }
}

export function rememberPc(target: HandoffTarget): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...target, savedAt: Date.now() }));
  } catch { /* storage unavailable: no chip */ }
}
