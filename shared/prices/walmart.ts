import { sameBarcode, walmartUpc } from './barcode.ts';
import type { RetailerEnv, RetailerOffer } from './types.ts';

/**
 * Walmart Affiliate Product Lookup.
 * GET {base}/items?upc=&publisherId=
 * Headers are an RSA-SHA256 signature over consumer id, timestamp, and key version.
 * Documented item fields include salePrice, msrp, clearance, rollBack, specialBuy, and stock.
 * https://walmart.io/docs/affiliates/v1/product-lookup
 */

const DEFAULT_BASE = 'https://developer.api.walmart.com/api-proxy/service/affil/product/v2';
const REQUEST_TIMEOUT_MS = 8000;

const RSA_ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

type WalmartItem = {
  itemId?: unknown;
  name?: unknown;
  msrp?: unknown;
  salePrice?: unknown;
  upc?: unknown;
  brandName?: unknown;
  size?: unknown;
  stock?: unknown;
  clearance?: unknown;
  rollBack?: unknown;
  specialBuy?: unknown;
  productUrl?: unknown;
  canonicalUrl?: unknown;
  availabilityStatus?: unknown;
  price?: unknown;
  listPrice?: unknown;
};

export type WalmartCreds = {
  consumerId: string;
  privateKey: string;
  keyVersion: string;
  publisherId: string;
  apiBase: string;
};

export function walmartCreds(env: RetailerEnv): WalmartCreds | null {
  if (!env.walmartConsumerId || !env.walmartPrivateKey || !env.walmartPublisherId) return null;
  return {
    consumerId: env.walmartConsumerId,
    privateKey: env.walmartPrivateKey,
    keyVersion: env.walmartKeyVersion || '1',
    publisherId: env.walmartPublisherId,
    apiBase: (env.walmartApiBase || DEFAULT_BASE).replace(/\/$/, ''),
  };
}

export function walmartPartlyConfigured(env: RetailerEnv): boolean {
  const any = Boolean(env.walmartConsumerId || env.walmartPrivateKey || env.walmartPublisherId);
  return any && !walmartCreds(env);
}

function pemBody(pem: string): string {
  return pem.replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
}

function decodePem(pem: string): Uint8Array {
  const binary = atob(pemBody(pem));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function derLength(length: number): Uint8Array {
  if (length < 128) return Uint8Array.of(length);
  const bytes: number[] = [];
  let rest = length;
  while (rest > 0) {
    bytes.unshift(rest & 0xff);
    rest = Math.floor(rest / 256);
  }
  return Uint8Array.of(0x80 | bytes.length, ...bytes);
}

function derWrap(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes([Uint8Array.of(tag), derLength(content.length), content]);
}

/** Web Crypto imports PKCS#8. Walmart also hands out PKCS#1 PEM files. */
function toPkcs8(pem: string): Uint8Array {
  const der = decodePem(pem);
  if (/BEGIN PRIVATE KEY/.test(pem) && !/BEGIN RSA PRIVATE KEY/.test(pem)) return der;
  if (!/BEGIN RSA PRIVATE KEY/.test(pem)) {
    throw new Error('Walmart private key must be an unencrypted PKCS#8 or PKCS#1 PEM.');
  }
  const oid = Uint8Array.of(
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  );
  const version = Uint8Array.of(0x02, 0x01, 0x00);
  return derWrap(0x30, concatBytes([version, oid, derWrap(0x04, der)]));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function walmartAuthHeaders(
  creds: Pick<WalmartCreds, 'consumerId' | 'privateKey' | 'keyVersion'>,
  timestamp: string,
): Promise<Record<string, string>> {
  const keyBytes = toPkcs8(creds.privateKey);
  const key = await crypto.subtle.importKey('pkcs8', new Uint8Array(keyBytes), RSA_ALGORITHM, false, ['sign']);
  const payload = new TextEncoder().encode(`${creds.consumerId}\n${timestamp}\n${creds.keyVersion}\n`);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, payload);
  return {
    'WM_SEC.AUTH_SIGNATURE': bytesToBase64(new Uint8Array(signature)),
    'WM_CONSUMER.ID': creds.consumerId,
    'WM_CONSUMER.INTIMESTAMP': timestamp,
    'WM_SEC.KEY_VERSION': creds.keyVersion,
    accept: 'application/json',
  };
}

function money(value: unknown): number | null {
  if (value && typeof value === 'object' && 'amount' in value) {
    return money((value as { amount?: unknown }).amount);
  }
  const amount = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100) / 100;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function flag(value: unknown): boolean {
  return value === true || value === 'true';
}

function availability(item: WalmartItem): string | null {
  const raw = text(item.stock) ?? text(item.availabilityStatus);
  if (!raw) return null;
  const normalized = raw.toLowerCase().replace(/[\s_]/g, '');
  if (normalized === 'available' || normalized === 'instock') return 'Available';
  if (normalized === 'notavailable' || normalized === 'outofstock' || normalized === 'unavailable') {
    return 'Not available';
  }
  return raw;
}

function productLink(item: WalmartItem): string | null {
  const raw = text(item.productUrl) ?? text(item.canonicalUrl);
  if (!raw) return null;
  if (raw.startsWith('https://')) return raw;
  if (raw.startsWith('/')) return `https://www.walmart.com${raw}`;
  return null;
}

function dealLabel(clearance: boolean, rollback: boolean, specialBuy: boolean, onSale: boolean): string | null {
  if (clearance) return 'Clearance';
  if (rollback) return 'Rollback';
  if (specialBuy) return 'Special buy';
  if (onSale) return 'Sale';
  return null;
}

export function mapWalmartItem(item: WalmartItem): RetailerOffer {
  const current = money(item.salePrice) ?? money(item.price);
  const list = money(item.msrp) ?? money(item.listPrice);
  const onSale = list != null && current != null && current < list;
  const regular = onSale ? list : current ?? list;
  const sale = onSale ? current : null;
  const offer: RetailerOffer = {
    retailer: 'walmart',
    mode: 'live',
    message: null,
    errorKind: null,
    productName: text(item.name),
    brand: text(item.brandName),
    size: text(item.size),
    regularPrice: regular,
    salePrice: sale,
    currency: 'USD',
    dealLabel: dealLabel(flag(item.clearance), flag(item.rollBack), flag(item.specialBuy), onSale),
    storeLabel: 'Walmart.com',
    productUrl: productLink(item),
    availability: availability(item),
  };
  if (offer.regularPrice == null) {
    return {
      ...offer,
      mode: 'unavailable',
      message: 'Walmart listed this barcode but did not return a price.',
      errorKind: 'no_price',
      regularPrice: null,
      salePrice: null,
      dealLabel: null,
    };
  }
  return offer;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function itemList(body: unknown): WalmartItem[] {
  if (Array.isArray(body)) return body.filter(isRecord);
  if (!isRecord(body)) return [];
  if (Array.isArray(body.items)) return body.items.filter(isRecord);
  if (isRecord(body.item)) return [body.item];
  if ('salePrice' in body || 'name' in body || 'itemId' in body || 'price' in body) return [body];
  return [];
}

function chooseItem(items: WalmartItem[], barcode: string): WalmartItem | null {
  const withCode = items.filter((item) => typeof item.upc === 'string');
  if (withCode.length > 0) {
    return withCode.find((item) => sameBarcode(String(item.upc), barcode)) ?? null;
  }
  return items[0] ?? null;
}

export async function fetchWalmartOffer(
  barcode: string,
  env: RetailerEnv,
  fetchImpl: typeof fetch,
  now: number,
): Promise<RetailerOffer> {
  if (walmartPartlyConfigured(env)) {
    return blank(
      'Walmart is only partly configured. Set WALMART_CONSUMER_ID, WALMART_PRIVATE_KEY, and WALMART_PUBLISHER_ID.',
      'not_configured',
    );
  }
  const creds = walmartCreds(env);
  if (!creds) throw new Error('Walmart credentials are missing.');

  try {
    const headers = await walmartAuthHeaders(creds, String(now));
    if (typeof crypto.randomUUID === 'function') headers['WM_QOS.CORRELATION_ID'] = crypto.randomUUID();
    const params = new URLSearchParams({
      upc: walmartUpc(barcode),
      publisherId: creds.publisherId,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetchImpl(`${creds.apiBase}/items?${params.toString()}`, {
        headers,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 400 || response.status === 404) {
      return blank('Walmart has no listing for this barcode.', 'not_listed');
    }
    if (response.status === 401 || response.status === 403) {
      return blank('Walmart rejected the server credentials.', 'upstream');
    }
    if (!response.ok) {
      return blank(`Walmart product request failed (${response.status}).`, 'upstream');
    }

    const item = chooseItem(itemList(await response.json()), barcode);
    if (!item) return blank('Walmart has no listing for this barcode.', 'not_listed');
    return mapWalmartItem(item);
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError'
      ? 'Walmart took too long to answer.'
      : error instanceof Error
        ? error.message
        : 'Walmart could not be reached.';
    return blank(message, 'upstream');
  }
}

function blank(message: string, errorKind: RetailerOffer['errorKind']): RetailerOffer {
  return {
    retailer: 'walmart',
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
    storeLabel: null,
    productUrl: null,
    availability: null,
  };
}
