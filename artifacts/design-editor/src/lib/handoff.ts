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

const DEFAULT_PORT = 47821;
const PRIVATE_HOST = /^(10\.\d{1,3}|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))(\.\d{1,3}){2}$/;

export const handoffHttpUrl = ({ host, port, token }: HandoffTarget) =>
  `http://${host}:${port}/handoff.spx?token=${token}`;

export const handoffQrPayload = (target: HandoffTarget) =>
  `spiexel-handoff://download?url=http://${target.host}:${target.port}/handoff.spx&token=${target.token}`;

/**
 * Accepts the QR payload, the full http URL, or what a person would type:
 * "192.168.1.5 abcd2345" (optionally with ":port"). Local addresses only.
 */
export function parseHandoff(input: string): HandoffTarget | null {
  let text = input.trim();
  let token = '';
  if (/^spiexel-handoff:\/\/download\?/i.test(text)) {
    const query = new URLSearchParams(text.slice(text.indexOf('?') + 1));
    text = query.get('url') ?? '';
    token = query.get('token') ?? '';
  } else {
    const typed = /^(\S+)\s+([A-Za-z0-9_-]{4,64})$/.exec(text);
    if (typed) [, text, token] = typed;
  }
  try {
    const url = new URL(/^http:\/\//i.test(text) ? text : `http://${text}`);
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

let receiveOpen = false;
const listeners = new Set<() => void>();
const setReceiveOpen = (open: boolean) => {
  receiveOpen = open;
  listeners.forEach((listener) => listener());
};

export const openReceiveFromPc = () => setReceiveOpen(true);
/** True if the sheet was open (used by the Android back button). */
export function closeReceiveFromPc(): boolean {
  if (!receiveOpen) return false;
  setReceiveOpen(false);
  return true;
}
export const isReceiveOpen = () => receiveOpen;
export function subscribeReceive(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
