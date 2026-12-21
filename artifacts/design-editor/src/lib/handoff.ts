/**
 * Offline "Send to Phone" handoff: link format shared by the desktop QR code and
 * the Android receiver, plus the open/close state of the receive sheet.
 */
import { Capacitor } from '@capacitor/core';

export interface HandoffTarget {
  host: string;
  port: number;
  token: string;
}

/** download: phone takes the PC's project. upload: phone sends its own. */
export type HandoffAction = 'download' | 'upload';

const DEFAULT_PORT = 47821;
const PRIVATE_HOST = /^(10\.\d{1,3}|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))(\.\d{1,3}){2}$/;

const filePath = (action: HandoffAction) => (action === 'upload' ? 'upload.spx' : 'handoff.spx');

export const handoffHttpUrl = ({ host, port, token }: HandoffTarget, action: HandoffAction = 'download') =>
  `http://${host}:${port}/${filePath(action)}?token=${token}`;

export const handoffQrPayload = ({ host, port, token }: HandoffTarget, action: HandoffAction = 'download') =>
  `spiexel-handoff://${action}?url=http://${host}:${port}/${filePath(action)}&token=${token}`;

/**
 * Accepts the QR payload, the full http URL, or what a person would type:
 * "192.168.1.5 abcd2345" (optionally with ":port"). Local addresses only.
 */
export function parseHandoff(input: string, action: HandoffAction = 'download'): HandoffTarget | null {
  let text = input.trim();
  let token = '';
  const link = /^spiexel-handoff:\/\/(download|upload)\?/i.exec(text);
  if (link) {
    if (link[1].toLowerCase() !== action) return null;
    const query = new URLSearchParams(text.slice(text.indexOf('?') + 1));
    text = query.get('url') ?? '';
    token = query.get('token') ?? '';
  } else {
    const typed = /^(\S+)\s+([A-Za-z0-9_-]{4,64})$/.exec(text);
    if (typed) [, text, token] = typed;
  }
  try {
    const url = new URL(/^http:\/\//i.test(text) ? text : `http://${text}`);
    // A pasted URL for the other direction is a mistake, not an address.
    if (url.pathname !== '/' && url.pathname !== `/${filePath(action)}`) return null;
    token = (token || url.searchParams.get('token') || '').toLowerCase();
    const port = url.port ? Number(url.port) : DEFAULT_PORT;
    if (!PRIVATE_HOST.test(url.hostname) || !/^[a-z0-9_-]{4,64}$/.test(token)) return null;
    return { host: url.hostname, port, token };
  } catch {
    return null;
  }
}

export const canReceiveFromPc = () =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('IncomingFile');

type Serialize = () => Promise<{ bytes: Uint8Array; name: string }>;
export type HandoffSheet = { action: 'download' } | { action: 'upload'; serialize: Serialize } | null;

let sheet: HandoffSheet = null;
const listeners = new Set<() => void>();
const setSheet = (next: HandoffSheet) => {
  sheet = next;
  listeners.forEach((listener) => listener());
};

export const openReceiveFromPc = () => setSheet({ action: 'download' });
export const openSendToPc = (serialize: Serialize) => setSheet({ action: 'upload', serialize });
/** True if the sheet was open (used by the Android back button). */
export function closeHandoffSheet(): boolean {
  if (!sheet) return false;
  setSheet(null);
  return true;
}
export const getHandoffSheet = () => sheet;
export function subscribeHandoffSheet(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
