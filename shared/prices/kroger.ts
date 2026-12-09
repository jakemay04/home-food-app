import { gtin13, sameBarcode } from './barcode.ts';
import type { RetailerEnv, RetailerOffer } from './types.ts';

/**
 * Kroger Public API.
 * Auth: POST {base}/connect/oauth2/token with client credentials.
 * Locations: GET {base}/locations?filter.zipCode.near=
 * Products: GET {base}/products?filter.term=&filter.locationId=
 * A location id is required for regular and promo prices. promo 0 means no sale.
 * https://developer.kroger.com/documentation/api-products/public/products/overview
 */

const DEFAULT_BASE = 'https://api.kroger.com/v1';
const REQUEST_TIMEOUT_MS = 8000;

type KrogerPrice = {
  regular?: unknown;
  promo?: unknown;
};

type KrogerItem = {
  itemId?: unknown;
  price?: KrogerPrice;
  size?: unknown;
};

type KrogerProduct = {
  productId?: unknown;
  upc?: unknown;
  brand?: unknown;
  description?: unknown;
  productPageURI?: unknown;
  items?: KrogerItem[];
  nationalPrice?: KrogerPrice;
};

export type KrogerCreds = {
  clientId: string;
  clientSecret: string;
  apiBase: string;
};

export function krogerCreds(env: RetailerEnv): KrogerCreds | null {
  if (!env.krogerClientId || !env.krogerClientSecret) return null;
  return {
    clientId: env.krogerClientId,
    clientSecret: env.krogerClientSecret,
    apiBase: (env.krogerApiBase || DEFAULT_BASE).replace(/\/$/, ''),
  };
}

export function krogerPartlyConfigured(env: RetailerEnv): boolean {
  return Boolean(env.krogerClientId || env.krogerClientSecret) && !krogerCreds(env);
}

let tokenCache: { key: string; token: string; expiresAt: number } | null = null;

export function clearKrogerTokenCache(): void {
  tokenCache = null;
}

function money(value: unknown): number | null {
  const amount = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100) / 100;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function krogerFetch(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function basicAuth(clientId: string, clientSecret: string): string {
  const bytes = new TextEncoder().encode(`${clientId}:${clientSecret}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

async function accessToken(creds: KrogerCreds, fetchImpl: typeof fetch, now: number): Promise<string> {
  const key = `${creds.apiBase}|${creds.clientId}`;
  if (tokenCache && tokenCache.key === key && tokenCache.expiresAt > now) return tokenCache.token;

  const response = await krogerFetch(`${creds.apiBase}/connect/oauth2/token`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: basicAuth(creds.clientId, creds.clientSecret),
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=product.compact',
  }, fetchImpl);

  const body = await readJson(response);
  const token = body && typeof body === 'object' && 'access_token' in body ? String(body.access_token ?? '') : '';
  const expiresIn =
    body && typeof body === 'object' && 'expires_in' in body ? Number(body.expires_in) : Number.NaN;
  if (!response.ok || !token) {
    throw new Error(`Kroger token request failed (${response.status}).`);
  }

  const lifetime = Number.isFinite(expiresIn) ? Math.max(30, expiresIn - 60) : 15 * 60;
  tokenCache = { key, token, expiresAt: now + lifetime * 1000 };
  return token;
}

type StoreHit = { locationId: string; label: string };

async function nearbyStore(
  creds: KrogerCreds,
  token: string,
  zipCode: string,
  fetchImpl: typeof fetch,
): Promise<StoreHit | null> {
  const params = new URLSearchParams({
    'filter.zipCode.near': zipCode,
    'filter.radiusInMiles': '25',
    'filter.limit': '8',
  });
  const response = await krogerFetch(`${creds.apiBase}/locations?${params.toString()}`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  }, fetchImpl);
  if (!response.ok) throw new Error(`Kroger location request failed (${response.status}).`);
  const body = await readJson(response);
  const rows = body && typeof body === 'object' && Array.isArray((body as { data?: unknown }).data)
    ? (body as { data: unknown[] }).data
    : [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const location = row as {
      locationId?: unknown;
      chain?: unknown;
      name?: unknown;
      address?: { city?: unknown; state?: unknown };
    };
    const locationId = text(location.locationId);
    if (!locationId) continue;
    const who = text(location.name) ?? text(location.chain) ?? 'Kroger';
    const place = [text(location.address?.city), text(location.address?.state)].filter(Boolean).join(', ');
    return { locationId, label: place ? `${who} · ${place}` : who };
  }
  return null;
}

function productPage(uri: unknown): string | null {
  const path = text(uri);
  if (!path) return null;
  if (path.startsWith('https://')) return path;
  if (path.startsWith('/')) return `https://www.kroger.com${path}`;
  return null;
}

function matchesBarcode(product: KrogerProduct, barcode: string): boolean {
  if (typeof product.upc === 'string' && sameBarcode(product.upc, barcode)) return true;
  if (typeof product.productId === 'string' && sameBarcode(product.productId, barcode)) return true;
  return (product.items ?? []).some(
    (item) => typeof item.itemId === 'string' && sameBarcode(item.itemId, barcode),
  );
}

function priceOf(product: KrogerProduct, barcode: string): { regular: number | null; promo: number | null; size: string | null } {
  const items = product.items ?? [];
  const item =
    items.find((entry) => typeof entry.itemId === 'string' && sameBarcode(entry.itemId, barcode)) ?? items[0];
  const price = item?.price ?? product.nationalPrice;
  return {
    regular: money(price?.regular),
    promo: money(price?.promo),
    size: text(item?.size),
  };
}

function toOffer(product: KrogerProduct, barcode: string, store: StoreHit | null): RetailerOffer {
  const priced = priceOf(product, barcode);
  const promo = priced.promo != null && priced.regular != null && priced.promo < priced.regular ? priced.promo : null;
  const base: RetailerOffer = {
    retailer: 'kroger',
    mode: 'live',
    message: null,
    errorKind: null,
    productName: text(product.description),
    brand: text(product.brand),
    size: priced.size,
    regularPrice: priced.regular ?? priced.promo,
    salePrice: promo,
    currency: 'USD',
    dealLabel: promo != null ? 'Sale' : null,
    storeLabel: store?.label ?? 'Kroger',
    productUrl: productPage(product.productPageURI),
    availability: null,
  };
  if (base.regularPrice == null) {
    return {
      ...base,
      mode: 'unavailable',
      message: 'Kroger listed this barcode but did not return a price.',
      errorKind: 'no_price',
      regularPrice: null,
      salePrice: null,
      dealLabel: null,
    };
  }
  return base;
}

async function searchProducts(
  creds: KrogerCreds,
  token: string,
  term: string,
  locationId: string | null,
  fetchImpl: typeof fetch,
): Promise<KrogerProduct[]> {
  const params = new URLSearchParams({ 'filter.term': term, 'filter.limit': '8' });
  if (locationId) params.set('filter.locationId', locationId);
  const response = await krogerFetch(`${creds.apiBase}/products?${params.toString()}`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  }, fetchImpl);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`Kroger product request failed (${response.status}).`);
  const body = await readJson(response);
  const rows = body && typeof body === 'object' && Array.isArray((body as { data?: unknown }).data)
    ? (body as { data: unknown[] }).data
    : [];
  return rows.filter((row): row is KrogerProduct => Boolean(row) && typeof row === 'object');
}

export async function fetchKrogerOffer(
  barcode: string,
  zipCode: string | null,
  env: RetailerEnv,
  fetchImpl: typeof fetch,
  now: number,
): Promise<RetailerOffer> {
  if (krogerPartlyConfigured(env)) {
    return unavailable(
      'Kroger is only partly configured. Set both KROGER_CLIENT_ID and KROGER_CLIENT_SECRET.',
      'not_configured',
    );
  }
  const creds = krogerCreds(env);
  if (!creds) throw new Error('Kroger credentials are missing.');
  if (!zipCode) {
    return unavailable('Enter a ZIP code to see a Kroger price for a nearby store.', 'needs_zip');
  }

  try {
    const token = await accessToken(creds, fetchImpl, now);
    const store = await nearbyStore(creds, token, zipCode, fetchImpl);
    if (!store) {
      return unavailable(`No Kroger store was found within 25 miles of ${zipCode}.`, 'no_store');
    }

    const terms = [barcode, gtin13(barcode)].filter((term, index, all) => all.indexOf(term) === index);
    let match: KrogerProduct | null = null;
    for (const term of terms) {
      const products = await searchProducts(creds, token, term, store.locationId, fetchImpl);
      match = products.find((product) => matchesBarcode(product, barcode)) ?? null;
      if (match) break;
    }
    if (!match) {
      return unavailable(`Kroger has no listing for this barcode at ${store.label}.`, 'not_listed', store.label);
    }
    return toOffer(match, barcode, store);
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError'
      ? 'Kroger took too long to answer.'
      : error instanceof Error
        ? error.message
        : 'Kroger could not be reached.';
    return unavailable(message, 'upstream');
  }
}

function unavailable(
  message: string,
  errorKind: RetailerOffer['errorKind'],
  storeLabel: string | null = null,
): RetailerOffer {
  return {
    retailer: 'kroger',
    mode: 'unavailable',
    message,
    errorKind,
    productName: null,
    brand: null,
    size: null,
    regularPrice: null,
    salePrice: null,
    currency: 'USD',
    dealLabel: null,
    storeLabel,
    productUrl: null,
    availability: null,
  };
}
