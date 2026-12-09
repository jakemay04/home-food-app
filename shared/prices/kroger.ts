import { cleanProductName, krogerProductIds, sameBarcode } from './barcode.ts';
import type { RetailerEnv, RetailerOffer } from './types.ts';

/**
 * Kroger Public API.
 * Auth: POST {base}/connect/oauth2/token with client credentials.
 * Locations: GET {base}/locations?filter.zipCode.near=
 * Priced product: GET {base}/products/{productId}?filter.locationId=
 * filter.term searches descriptions, not barcodes. filter.productId ignores
 * filter.locationId, so that call returns no store price.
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
  aliasProductIds?: unknown;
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

const GROCERY_DEPARTMENT = /\b(grocery|produce|bakery|deli|meat|seafood|dairy|frozen|pantry|eggs|cheese|natural foods)\b/i;
const NON_GROCERY_NAME = /\b(fuel|pharmacy|liquor|wine|spirits)\b/i;

function isGroceryLocation(location: {
  name?: unknown;
  departments?: unknown;
}): boolean {
  const departmentRows = Array.isArray(location.departments) ? location.departments : [];
  const departments = departmentRows
    .map((department) => {
      if (typeof department === 'string') return text(department);
      if (!department || typeof department !== 'object') return null;
      const row = department as { name?: unknown; departmentName?: unknown };
      return text(row.name) ?? text(row.departmentName);
    })
    .filter((department): department is string => department !== null);

  if (departments.length > 0) {
    return departments.some((department) => GROCERY_DEPARTMENT.test(department));
  }

  const name = text(location.name);
  return Boolean(name && (/\b(grocery|market)\b/i.test(name) || !NON_GROCERY_NAME.test(name)));
}

async function nearbyStore(
  creds: KrogerCreds,
  token: string,
  zipCode: string,
  fetchImpl: typeof fetch,
): Promise<StoreHit | null> {
  const params = new URLSearchParams({
    'filter.zipCode.near': zipCode,
    'filter.radiusInMiles': '25',
    'filter.limit': '50',
  });
  const response = await krogerFetch(`${creds.apiBase}/locations?${params.toString()}`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  }, fetchImpl);
  if (!response.ok) throw new Error(`Kroger location request failed (${response.status}).`);
  const body = await readJson(response);
  const rows = body && typeof body === 'object' && Array.isArray((body as { data?: unknown }).data)
    ? (body as { data: unknown[] }).data
    : [];

  let nearestOther: StoreHit | null = null;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const location = row as {
      locationId?: unknown;
      chain?: unknown;
      name?: unknown;
      departments?: unknown;
      address?: { city?: unknown; state?: unknown };
    };
    const locationId = text(location.locationId);
    if (!locationId) continue;
    if (!isGroceryLocation(location)) continue;
    const who = text(location.name) ?? text(location.chain) ?? 'Kroger';
    const place = [text(location.address?.city), text(location.address?.state)].filter(Boolean).join(', ');
    const hit = { locationId, label: place ? `${who} · ${place}` : who };
    if (/smith/i.test(`${text(location.chain) ?? ''} ${text(location.name) ?? ''}`)) return hit;
    nearestOther ??= hit;
  }
  return nearestOther;
}

function productPage(uri: unknown): string | null {
  const path = text(uri);
  if (!path) return null;
  if (path.startsWith('https://')) return path;
  if (path.startsWith('/')) return `https://www.kroger.com${path}`;
  return null;
}

function matchesProductId(product: KrogerProduct, productId: string): boolean {
  if (typeof product.productId === 'string' && sameBarcode(product.productId, productId)) return true;
  if (typeof product.upc === 'string' && sameBarcode(product.upc, productId)) return true;
  if (Array.isArray(product.aliasProductIds)) {
    if (product.aliasProductIds.some((alias) => typeof alias === 'string' && sameBarcode(alias, productId))) return true;
  }
  return (product.items ?? []).some(
    (item) => typeof item.itemId === 'string' && sameBarcode(item.itemId, productId),
  );
}

function priceOf(product: KrogerProduct, productId: string): { regular: number | null; promo: number | null; size: string | null } {
  const items = product.items ?? [];
  const item =
    items.find((entry) => typeof entry.itemId === 'string' && sameBarcode(entry.itemId, productId)) ?? items[0];
  const price = item?.price ?? product.nationalPrice;
  return {
    regular: money(price?.regular),
    promo: money(price?.promo),
    size: text(item?.size),
  };
}

function toOffer(product: KrogerProduct, productId: string, store: StoreHit | null): RetailerOffer {
  const priced = priceOf(product, productId);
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

function readProducts(body: unknown): KrogerProduct[] {
  if (!body || typeof body !== 'object') return [];
  const data = (body as { data?: unknown }).data;
  if (Array.isArray(data)) {
    return data.filter((row): row is KrogerProduct => Boolean(row) && typeof row === 'object');
  }
  if (data && typeof data === 'object') return [data as KrogerProduct];
  return [];
}

async function fetchProductById(
  creds: KrogerCreds,
  token: string,
  productId: string,
  locationId: string,
  fetchImpl: typeof fetch,
): Promise<KrogerProduct | null> {
  const params = new URLSearchParams({ 'filter.locationId': locationId });
  const response = await krogerFetch(`${creds.apiBase}/products/${productId}?${params.toString()}`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  }, fetchImpl);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Kroger product request failed (${response.status}).`);
  const products = readProducts(await readJson(response));
  return products.find((product) => matchesProductId(product, productId)) ?? null;
}

const NAME_SEARCH_LIMIT = 8;
const NAME_STOP = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'with', 'for', 'in', 'on', 'to', 'from']);
const NAME_CONTAINER = new Set([
  'canned', 'can', 'cans', 'bag', 'bags', 'box', 'boxes', 'jar', 'jars', 'bottle', 'bottles',
  'loaf', 'tub', 'tubs', 'pkg', 'package', 'packages', 'pack', 'packs',
]);
const NAME_SIZE = new Set([
  'oz', 'ounce', 'ounces', 'lb', 'lbs', 'pound', 'pounds', 'gal', 'gallon', 'gallons',
  'ml', 'l', 'liter', 'litre', 'ct', 'count', 'pk', 'dozen', 'qt', 'quart', 'pt', 'pint', 'pints',
  'kg', 'g', 'gram', 'grams', 'fl', 'fz',
]);

export function nameTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0 && !NAME_STOP.has(word) && (word.length > 1 || /\d/.test(word)));
}

function queryTokens(value: string): string[] {
  const tokens = nameTokens(value);
  const withoutContainer = tokens.filter((word) => !NAME_CONTAINER.has(word));
  return withoutContainer.length >= 2 ? withoutContainer : tokens;
}

/**
 * One Kroger product, or null when the name is too broad or fits more than one item.
 * Extra description words other than a size reject a near miss such as sharp cheddar
 * for a search of shredded cheddar.
 */
export function matchNamedProduct(query: string, products: readonly KrogerProduct[]): KrogerProduct | null {
  const wanted = queryTokens(query);
  if (wanted.length < 2) return null;
  const wantedSet = new Set(wanted);
  const matches: KrogerProduct[] = [];
  for (const product of products) {
    const brand = nameTokens(typeof product.brand === 'string' ? product.brand : '');
    const description = nameTokens(typeof product.description === 'string' ? product.description : '');
    const hay = new Set([...brand, ...description]);
    if (!wanted.every((word) => hay.has(word))) continue;
    const extras = description.filter((word) => !wantedSet.has(word) && !NAME_SIZE.has(word));
    if (extras.length > 0) continue;
    matches.push(product);
  }
  const ids = new Set(
    matches
      .map((product) => (typeof product.productId === 'string' ? product.productId : ''))
      .filter((id) => id.length > 0),
  );
  if (ids.size !== 1) return null;
  return matches[0] ?? null;
}

async function searchProductsByName(
  creds: KrogerCreds,
  token: string,
  term: string,
  locationId: string,
  fetchImpl: typeof fetch,
): Promise<KrogerProduct[]> {
  const params = new URLSearchParams({
    'filter.term': term,
    'filter.locationId': locationId,
    'filter.limit': String(NAME_SEARCH_LIMIT),
  });
  const response = await krogerFetch(`${creds.apiBase}/products?${params.toString()}`, {
    headers: { accept: 'application/json', authorization: `Bearer ${token}` },
  }, fetchImpl);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`Kroger product request failed (${response.status}).`);
  return readProducts(await readJson(response));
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
      return unavailable(`No Kroger grocery store was found within 25 miles of ${zipCode}.`, 'no_store');
    }

    const ids = krogerProductIds(barcode);
    let match: KrogerProduct | null = null;
    for (const productId of ids) {
      match = await fetchProductById(creds, token, productId, store.locationId, fetchImpl);
      if (match) break;
    }
    if (!match) {
      return unavailable(`Kroger has no listing for this barcode at ${store.label}.`, 'not_listed', store.label);
    }
    return toOffer(match, text(match.productId) ?? ids[0] ?? barcode, store);
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError'
      ? 'Kroger took too long to answer.'
      : error instanceof Error
        ? error.message
        : 'Kroger could not be reached.';
    return unavailable(message, 'upstream');
  }
}

const NO_NAME_MATCH = 'No single Kroger product matches this name.';

export async function fetchKrogerOfferByName(
  name: string,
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
  if (!creds) {
    return unavailable('No barcode, so Kroger has no price for this item.', 'not_configured');
  }
  const query = cleanProductName(name);
  const tokens = query ? queryTokens(query) : [];
  if (!query || tokens.length < 2) return unavailable(NO_NAME_MATCH, 'not_listed');
  if (!zipCode) {
    return unavailable('Enter a ZIP code to see a Kroger price for a nearby store.', 'needs_zip');
  }

  try {
    const token = await accessToken(creds, fetchImpl, now);
    const store = await nearbyStore(creds, token, zipCode, fetchImpl);
    if (!store) {
      return unavailable(`No Kroger grocery store was found within 25 miles of ${zipCode}.`, 'no_store');
    }
    const products = await searchProductsByName(creds, token, tokens.slice(0, 8).join(' '), store.locationId, fetchImpl);
    const match = matchNamedProduct(query, products);
    if (!match) {
      return unavailable(`No single Kroger product matches this name at ${store.label}.`, 'not_listed', store.label);
    }
    return toOffer(match, text(match.productId) ?? tokens.join(' '), store);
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
