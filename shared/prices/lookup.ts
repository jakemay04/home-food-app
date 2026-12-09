import { cleanProductName, normalizeBarcode, normalizeZip } from './barcode.ts';
import { fetchKrogerOffer, fetchKrogerOfferByName, krogerCreds, krogerPartlyConfigured } from './kroger.ts';
import { fetchOpenFoodFacts } from './openFoodFacts.ts';
import { SAMPLE_NOTICE, sampleOffer } from './sample.ts';
import type { CatalogProduct, LookupResponse, PriceCache, RetailerEnv, RetailerOffer } from './types.ts';
import { isLookupResponse } from './validate.ts';

export { isLookupResponse };

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export type LookupDeps = {
  env: RetailerEnv;
  fetch?: typeof fetch;
  now?: () => Date;
  cache?: PriceCache;
};

function noticeFor(offers: RetailerOffer[]): string | null {
  return offers.some((offer) => offer.mode === 'sample') ? SAMPLE_NOTICE : null;
}

function shouldCache(response: LookupResponse): boolean {
  if (!response.retailers.some((offer) => offer.mode === 'live')) return false;
  return !response.retailers.some((offer) => offer.errorKind === 'upstream' || offer.errorKind === 'no_price');
}

function cacheKey(barcode: string | null, name: string | null, zipCode: string | null): string {
  const place = zipCode ?? '';
  if (barcode) return `${barcode}|${place}`;
  return `name:${(name ?? '').toLowerCase()}|${place}`;
}

const NO_CATALOG: CatalogProduct = {
  found: false,
  name: null,
  brand: null,
  quantityLabel: null,
  imageUrl: null,
  source: 'none',
  message: null,
};

export async function lookupBarcode(
  input: { barcode?: string | null; name?: string | null; zipCode?: string | null },
  deps: LookupDeps,
): Promise<LookupResponse> {
  const rawBarcode = typeof input.barcode === 'string' ? input.barcode.trim() : '';
  const barcode = rawBarcode ? normalizeBarcode(rawBarcode) : null;
  if (rawBarcode && !barcode) throw new LookupError('Enter an 8 to 14 digit barcode.');
  const name = barcode ? null : cleanProductName(input.name);
  if (!barcode && !name) throw new LookupError('Enter an 8 to 14 digit barcode.');
  const zipCode = normalizeZip(input.zipCode);
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now?.() ?? new Date();
  const key = cacheKey(barcode, name, zipCode);
  const liveConfigured = Boolean(krogerCreds(deps.env));

  if (deps.cache && liveConfigured) {
    try {
      const hit = await deps.cache.get(key);
      if (hit && now.getTime() - hit.fetchedAt < CACHE_TTL_MS && isLookupResponse(hit.payload)) {
        return {
          ...hit.payload,
          cached: true,
          fetchedAt: new Date(hit.fetchedAt).toISOString(),
        };
      }
    } catch {
      // A cache miss should still reach the retailers.
    }
  }

  const krogerPromise: Promise<RetailerOffer> = barcode
    ? krogerPartlyConfigured(deps.env) || krogerCreds(deps.env)
      ? fetchKrogerOffer(barcode, zipCode, deps.env, fetchImpl, now.getTime())
      : Promise.resolve(sampleOffer(barcode, zipCode))
    : fetchKrogerOfferByName(name ?? '', zipCode, deps.env, fetchImpl, now.getTime());

  const [product, kroger] = await Promise.all([
    barcode ? fetchOpenFoodFacts(barcode, fetchImpl) : Promise.resolve(NO_CATALOG),
    krogerPromise,
  ]);

  const retailers = [kroger];
  const response: LookupResponse = {
    barcode: barcode ?? '',
    zipCode,
    fetchedAt: now.toISOString(),
    cached: false,
    notice: noticeFor(retailers),
    configured: {
      kroger: Boolean(krogerCreds(deps.env)),
    },
    product,
    retailers,
  };

  if (deps.cache && shouldCache(response)) {
    try {
      await deps.cache.set(key, response, now.getTime());
    } catch {
      // The shopper still gets this response if the cache write fails.
    }
  }

  return response;
}

export class LookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LookupError';
  }
}
