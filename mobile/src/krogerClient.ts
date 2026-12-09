import { useEffect, useState } from 'react';
import { isKrogerAuthorizeUrl, isKrogerCartUrl } from '../../shared/prices/krogerCart.ts';
import { supabase } from './lib/supabase';

export type KrogerStatus = {
  connected: boolean;
  configured: boolean;
  message: string | null;
};

export type KrogerCartLine = {
  name: string;
  barcode: string | null;
  quantity: number;
};

export type KrogerAdded = {
  name: string;
  upc: string;
  quantity: number;
  note: string | null;
};

export type KrogerSkipped = {
  name: string;
  reason: string;
};

export type KrogerAddResult = {
  cartUrl: string;
  added: KrogerAdded[];
  skipped: KrogerSkipped[];
  warning: string | null;
};

export type KrogerNotice = { text: string; ok: boolean } | null;

export type KrogerConsume = {
  ok: boolean;
  message: string | null;
  preview: boolean;
};

const HASH_KEY = 'smart-pantry-kroger-hash';
const SUCCESS = 'Your Kroger account is connected. Send a cart when you are ready.';

function localOverride(): string | null {
  const raw = process.env.EXPO_PUBLIC_KROGER_CONNECT_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return null;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return raw;
  } catch {
    return null;
  }
}

function errorText(payload: unknown, status: number): string {
  if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
    return payload.error;
  }
  return `Kroger sign-in failed (${status}).`;
}

async function messageFrom(error: unknown): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
    if (context && typeof context.json === 'function') {
      try {
        const payload = await context.json();
        const text = errorText(payload, 400);
        if (!text.startsWith('Kroger sign-in failed')) return text;
      } catch {
        /* The body was empty or already read. */
      }
    }
  }
  const message = error instanceof Error ? error.message : '';
  if (/failed to send|relay|404|not found|function/i.test(message)) {
    return 'The Kroger connection service is not deployed yet. Deploy the kroger-connect function, then try again.';
  }
  return message || 'Kroger sign-in could not be reached.';
}

async function post(body: Record<string, unknown>): Promise<unknown> {
  const direct = localOverride();
  if (direct) {
    const response = await fetch(direct, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new Error(errorText(payload, response.status));
    return payload;
  }

  const { data, error } = await supabase.functions.invoke('kroger-connect', { body });
  if (error) throw new Error(await messageFrom(error));
  return data;
}

function isStatus(value: unknown): value is KrogerStatus {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.connected === 'boolean'
    && typeof record.configured === 'boolean'
    && (record.message === null || typeof record.message === 'string');
}

function isLineList<T>(value: unknown, item: (row: unknown) => row is T): value is T[] {
  return Array.isArray(value) && value.every(item);
}

function isAdded(value: unknown): value is KrogerAdded {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.name === 'string'
    && typeof record.upc === 'string'
    && typeof record.quantity === 'number'
    && (record.note === null || typeof record.note === 'string');
}

function isSkipped(value: unknown): value is KrogerSkipped {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.name === 'string' && typeof record.reason === 'string';
}

function isAddResult(value: unknown): value is KrogerAddResult {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.cartUrl === 'string'
    && isKrogerCartUrl(record.cartUrl)
    && isLineList(record.added, isAdded)
    && isLineList(record.skipped, isSkipped)
    && (record.warning === null || typeof record.warning === 'string');
}

export async function krogerStatus(): Promise<KrogerStatus> {
  try {
    const body = await post({ action: 'status' });
    if (!isStatus(body)) {
      return { connected: false, configured: false, message: 'Kroger sign-in returned an unexpected response.' };
    }
    return body;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Kroger sign-in could not be reached.';
    return { connected: false, configured: false, message };
  }
}

export async function beginKrogerSignIn(): Promise<string | null> {
  if (typeof window === 'undefined') return 'Kroger sign-in opens in the browser.';
  try {
    sessionStorage.setItem(HASH_KEY, window.location.hash || '');
  } catch {
    /* Private browsing can block storage. The server still checks state. */
  }
  try {
    const body = await post({ action: 'start', redirectUri: `${window.location.origin}/` });
    const authorize = body && typeof body === 'object' && 'authorizeUrl' in body
      ? String((body as { authorizeUrl?: unknown }).authorizeUrl ?? '')
      : '';
    if (!isKrogerAuthorizeUrl(authorize)) {
      try {
        sessionStorage.removeItem(HASH_KEY);
      } catch {
        /* Storage may be blocked. */
      }
      return 'The sign-in link from the server was not a Kroger address.';
    }
    window.location.assign(authorize);
    return null;
  } catch (error) {
    try {
      sessionStorage.removeItem(HASH_KEY);
    } catch {
      /* Storage may be blocked. */
    }
    return error instanceof Error ? error.message : 'Kroger sign-in could not be started.';
  }
}

export async function sendKrogerCart(items: KrogerCartLine[]): Promise<KrogerAddResult> {
  const body = await post({ action: 'add', items });
  if (!isAddResult(body)) throw new Error('Kroger returned an unexpected cart result.');
  return body;
}

export async function disconnectKroger(): Promise<void> {
  await post({ action: 'disconnect' });
}

function readKrogerQuery(): { code: string | null; state: string; error: string | null; errorDescription: string | null } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const state = params.get('state') ?? '';
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(state)) return null;
  if (!params.get('code') && !params.get('error')) return null;
  return {
    code: params.get('code'),
    state,
    error: params.get('error'),
    errorDescription: params.get('error_description'),
  };
}

function restoreAfterRedirect(hash: string): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('code');
  url.searchParams.delete('state');
  url.searchParams.delete('error');
  url.searchParams.delete('error_description');
  url.hash = hash;
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

let consumePromise: Promise<KrogerConsume> | null = null;

export function consumeKrogerRedirect(): Promise<KrogerConsume> {
  if (!consumePromise) consumePromise = consumeOnce();
  return consumePromise;
}

async function consumeOnce(): Promise<KrogerConsume> {
  if (typeof window === 'undefined') return { ok: false, message: null, preview: false };
  const query = readKrogerQuery();
  if (!query) return { ok: false, message: null, preview: false };
  let hash = '';
  try {
    hash = sessionStorage.getItem(HASH_KEY) ?? '';
    sessionStorage.removeItem(HASH_KEY);
  } catch {
    hash = '';
  }
  restoreAfterRedirect(hash);
  const preview = hash === '#preview-restock';
  try {
    await post({
      action: 'finish',
      state: query.state,
      redirectUri: `${window.location.origin}/`,
      ...(query.error
        ? { error: query.error, errorDescription: query.errorDescription }
        : { code: query.code }),
    });
    if (query.error) return { ok: false, message: 'Kroger did not finish signing you in. Try again.', preview };
    return { ok: true, message: SUCCESS, preview };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Kroger did not finish signing you in. Try again.';
    return { ok: false, message, preview };
  }
}

export function useKrogerReturn(): { pending: boolean; ok: boolean; message: string | null; preview: boolean; refresh: number } {
  const [state, setState] = useState(() => ({
    pending: readKrogerQuery() !== null,
    ok: false,
    message: null as string | null,
    preview: false,
    refresh: 0,
  }));

  useEffect(() => {
    let cancelled = false;
    consumeKrogerRedirect().then((result) => {
      if (cancelled) return;
      setState({
        pending: false,
        ok: result.ok,
        message: result.message,
        preview: result.preview,
        refresh: result.ok ? 1 : 0,
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
