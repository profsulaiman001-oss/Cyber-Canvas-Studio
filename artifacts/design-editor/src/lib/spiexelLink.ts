/**
 * Spiexel Link renderer API, shared by Showcase (Step 2) and Remote (Step 3).
 * State lives here, so the server keeps running when the modal is closed.
 */
import { useSyncExternalStore } from 'react';
import { toast } from '@/hooks/use-toast';

export type LinkChannel = 'link' | 'showcase' | 'remote';
export interface LinkMessage {
  channel: LinkChannel;
  action: string;
  payload?: unknown;
  ts: number;
}
export type LinkStatus = 'off' | 'starting' | 'waiting' | 'connected' | 'disconnected' | 'error';
export interface LinkSession {
  address: string;
  addresses: string[];
  port: number;
  token: string;
}
export interface LinkDevice { id: string; name: string; ip: string; rttMs: number | null }
export interface LinkState {
  devices: LinkDevice[];
  linkStatus: LinkStatus;
  connectedDeviceCount: number;
  session: LinkSession | null;
  error: string;
}

interface LinkBridge {
  linkStart: (address?: string) => Promise<LinkSession | null>;
  linkStop: () => Promise<void>;
  linkSend: (message: LinkMessage) => Promise<number>;
  onLinkStatus: (callback: (status: { count: number; devices?: LinkDevice[]; error?: string }) => void) => () => void;
  onLinkMessage: (callback: (message: LinkMessage) => void) => () => void;
}

function bridge(): LinkBridge | null {
  const desktop = (window as unknown as { spiexelDesktop?: Partial<LinkBridge> }).spiexelDesktop;
  return desktop?.linkStart ? (desktop as LinkBridge) : null;
}

/** When the phone last drove the editor; native pickers cannot be finished from the phone. */
export const remoteInput = { at: 0 };

export const isLinkSupported = () => bridge() !== null;

const OFF: LinkState = { linkStatus: 'off', connectedDeviceCount: 0, devices: [], session: null, error: '' };
const seenNames = new Set<string>();
let state = OFF;
let attempt = 0;
let wired = false;
const listeners = new Set<() => void>();
const handlers = new Set<(message: LinkMessage) => void>();

function set(next: LinkState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function wire(api: LinkBridge) {
  if (wired) return;
  wired = true;
  api.onLinkStatus(({ count, devices = [], error }) => {
    if (error) toast({ title: error, variant: 'destructive' });
    for (const d of devices) {
      if (!d.name || state.devices.some((x) => x.id === d.id && x.name)) continue;
      toast({ title: `${d.name} ${seenNames.has(d.name) ? 'reconnected' : 'connected'}` });
      seenNames.add(d.name);
    }
    for (const d of state.devices) {
      if (d.name && !devices.some((x) => x.id === d.id)) toast({ title: `${d.name} disconnected` });
    }
    if (error) return set({ ...OFF, linkStatus: 'error', error });
    const had = state.connectedDeviceCount > 0 || state.linkStatus === 'disconnected';
    set({ ...state, connectedDeviceCount: count, devices, linkStatus: count ? 'connected' : had ? 'disconnected' : 'waiting' });
  });
  api.onLinkMessage((message) => {
    if (message.channel === 'link' && message.action === 'test-ping') toast({ title: 'Test ping received from your phone' });
    handlers.forEach((handler) => handler(message));
  });
}

export async function startLink(address?: string): Promise<void> {
  const api = bridge();
  if (!api) return;
  wire(api);
  const mine = ++attempt;
  set({ ...OFF, linkStatus: 'starting' });
  try {
    const session = await api.linkStart(address);
    if (mine !== attempt || !session) return;
    // A phone may already have connected while the reply was in flight.
    set({ ...state, session, linkStatus: state.connectedDeviceCount ? 'connected' : 'waiting' });
  } catch (error) {
    if (mine !== attempt) return;
    const message = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '';
    set({ ...OFF, linkStatus: 'error', error: message || 'Could not start the server.' });
  }
}

export async function stopLink(): Promise<void> {
  attempt += 1;
  set(OFF);
  await bridge()?.linkStop();
}

/** Sends to every connected phone; resolves with how many there were. */
export async function sendLinkMessage(channel: LinkChannel, action: string, payload?: unknown): Promise<number> {
  return (await bridge()?.linkSend({ channel, action, payload, ts: Date.now() })) ?? 0;
}

/** Returns an unsubscribe function. */
export function onLinkMessage(handler: (message: LinkMessage) => void): () => void {
  handlers.add(handler);
  return () => { handlers.delete(handler); };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useSpiexelLink() {
  const snapshot = useSyncExternalStore(subscribe, () => state);
  return { ...snapshot, startLink, stopLink, sendLinkMessage, onLinkMessage };
}
