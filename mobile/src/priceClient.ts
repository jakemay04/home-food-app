import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanProductName, normalizeBarcode, normalizeZip } from '../../shared/prices/barcode';
import type { LookupResponse } from '../../shared/prices/types';
import { isLookupResponse } from '../../shared/prices/validate';
import { supabase } from './lib/supabase';

const STORAGE_KEY = 'smart-pantry-price-cache-v2';
const MEMORY_LIMIT = 40;

export type PriceLookupState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; result: LookupResponse };

type MemoryEntry = { at: number; state: PriceLookupState };

const memory = new Map<string, MemoryEntry>();
const inflight = new Map<string, Promise<PriceLookupState>>();

let hydratePromise: Promise<void> | null = null;

function cacheKey(barcode: string, zip: string): string {
  return `${barcode}|${zip}`;
}

function ttlFor(result: LookupResponse): number {
  if (result.retailers.some((offer) => offer.errorKind === 'not_listed' || offer.errorKind === 'no_price')) {
    return 2 * 60 * 1000;
  }
  if (result.retailers.some((offer) => offer.mode === 'sample')) return 30 * 60 * 1000;
  if (result.retailers.some((offer) => offer.mode === 'live')) return 6 * 60 * 60 * 1000;
  return 2 * 60 * 1000;
}

function persistable(result: LookupResponse): boolean {
  return !result.retailers.some((offer) => offer.errorKind === 'not_listed' || offer.errorKind === 'no_price');
}

function remember(key: string, state: PriceLookupState): void {
  memory.set(key, { at: Date.now(), state });
  if (memory.size <= MEMORY_LIMIT) return;
  const oldest = [...memory.entries()].sort((a, b) => a[1].at - b[1].at)[0];
  if (oldest) memory.delete(oldest[0]);
}

function fresh(key: string): PriceLookupState | null {
  const entry = memory.get(key);
  if (!entry || entry.state.status !== 'ready') return null;
  if (Date.now() - entry.at > ttlFor(entry.state.result)) {
    memory.delete(key);
    return null;
  }
  return entry.state;
}

export function peekPriceLookup(barcode: string, zip: string): PriceLookupState | null {
  return fresh(cacheKey(barcode, zip));
}

async function hydrate(): Promise<void> {
  if (!hydratePromise) {
    hydratePromise = AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return;
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (!value || typeof value !== 'object') continue;
          const entry = value as { at?: unknown; result?: unknown };
          if (typeof entry.at !== 'number' || !isLookupResponse(entry.result)) continue;
          const state: PriceLookupState = { status: 'ready', result: entry.result };
          if (Date.now() - entry.at > ttlFor(entry.result)) continue;
          memory.set(key, { at: entry.at, state });
        }
      })
      .catch(() => undefined);
  }
  await hydratePromise;
}

async function persist(): Promise<void> {
  const stored: Record<string, { at: number; result: LookupResponse }> = {};
  for (const [key, entry] of memory) {
    if (entry.state.status !== 'ready' || !persistable(entry.state.result)) continue;
    stored[key] = { at: entry.at, result: entry.state.result };
  }
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stored)).catch(() => undefined);
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : 'The price service could not be reached.';
  if (/failed to send a request|network request failed|fetch/i.test(message)) {
    return 'The price service could not be reached. Deploy the lookup-barcode function, then try again.';
  }
  if (/401|jwt|not authorized|sign in/i.test(message)) return 'Sign in again to look up prices.';
  return message;
}

async function requestLookup(body: { barcode?: string; name?: string; zipCode?: string }): Promise<unknown> {
  const direct = process.env.EXPO_PUBLIC_PRICE_LOOKUP_URL?.trim();
  if (direct) {
    const response = await fetch(direct, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Price lookup failed (${response.status}).`;
      throw new Error(message);
    }
    return payload;
  }

  const { data, error } = await supabase.functions.invoke('lookup-barcode', { body });
  if (error) throw new Error(error.message || 'The price service could not be reached.');
  return data;
}

async function load(
  body: { barcode?: string; name?: string; zipCode?: string },
  key: string,
  force: boolean,
): Promise<PriceLookupState> {
  await hydrate();
  if (!force) {
    const cached = fresh(key);
    if (cached) return cached;
  }

  try {
    const payload = await requestLookup(body);
    if (!isLookupResponse(payload)) {
      return { status: 'error', message: 'The price service returned an unexpected response.' };
    }
    const state: PriceLookupState = { status: 'ready', result: payload };
    remember(key, state);
    await persist();
    return state;
  } catch (error) {
    return { status: 'error', message: friendlyError(error) };
  }
}

function startLookup(
  key: string,
  body: { barcode?: string; name?: string; zipCode?: string },
  force: boolean,
): Promise<PriceLookupState> {
  if (!force) {
    const cached = fresh(key);
    if (cached) return Promise.resolve(cached);
  }
  const pending = inflight.get(key);
  if (pending) return pending;
  const promise = load(body, key, force).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

export function fetchPriceLookup(barcode: string, zip: string, force = false): Promise<PriceLookupState> {
  const code = normalizeBarcode(barcode);
  if (!code) return Promise.resolve({ status: 'error', message: 'Enter an 8 to 14 digit barcode.' });
  const normalizedZip = normalizeZip(zip) ?? '';
  return startLookup(cacheKey(code, normalizedZip), { barcode: code, zipCode: normalizedZip || undefined }, force);
}

export function fetchNamePriceLookup(name: string, zip: string, force = false): Promise<PriceLookupState> {
  const query = cleanProductName(name);
  if (!query) return Promise.resolve({ status: 'error', message: 'Enter a product name.' });
  const normalizedZip = normalizeZip(zip) ?? '';
  const key = cacheKey(`name:${query.toLowerCase()}`, normalizedZip);
  return startLookup(key, { name: query, zipCode: normalizedZip || undefined }, force);
}
