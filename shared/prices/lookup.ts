import { normalizeBarcode, normalizeZip } from './barcode.ts';
import { fetchKrogerOffer, krogerCreds, krogerPartlyConfigured } from './kroger.ts';
import { fetchOpenFoodFacts } from './openFoodFacts.ts';
import { SAMPLE_NOTICE, sampleOffer } from './sample.ts';
import type { LookupResponse, PriceCache, RetailerEnv, RetailerOffer } from './types.ts';
import { isLookupResponse } from './validate.ts';
import { fetchWalmartOffer, walmartCreds, walmartPartlyConfigured } from './walmart.ts';

export { isLookupResponse };

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export type LookupDeps = {
  env: RetailerEnv;
  fetch?: typeof fetch;
  now?: () => Date;
  cache?: PriceCache;
};

function noticeFor(offers: RetailerOffer[]): string | null {
  const samples = offers.filter((offer) => offer.mode === 'sample');
  if (samples.length === 0) return null;
  if (samples.length === offers.length) return SAMPLE_NOTICE;
  const names = samples.map((offer) => (offer.retailer === 'kroger' ? 'Kroger' : 'Walmart'));
  return `Sample prices for ${names.join(' and ')}. Those amounts are not live store prices.`;
}

function shouldCache(response: LookupResponse): boolean {
  if (!response.retailers.some((offer) => offer.mode === 'live')) return false;
  return !response.retailers.some((offer) => offer.errorKind === 'upstream' || offer.errorKind === 'no_price');
}

function cacheKey(barcode: string, zipCode: string | null): string {
  return `${barcode}|${zipCode ?? ''}`;
}

export async function lookupBarcode(
  input: { barcode: string; zipCode?: string | null },
  deps: LookupDeps,
): Promise<LookupResponse> {
  const barcode = normalizeBarcode(input.barcode);
  if (!barcode) throw new LookupError('Enter an 8 to 14 digit barcode.');
  const zipCode = normalizeZip(input.zipCode);
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now?.() ?? new Date();
  const key = cacheKey(barcode, zipCode);
  const liveConfigured = Boolean(krogerCreds(deps.env) || walmartCreds(deps.env));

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

  const krogerPromise: Promise<RetailerOffer> = krogerPartlyConfigured(deps.env) || krogerCreds(deps.env)
    ? fetchKrogerOffer(barcode, zipCode, deps.env, fetchImpl, now.getTime())
    : Promise.resolve(sampleOffer('kroger', barcode, zipCode));

  const walmartPromise: Promise<RetailerOffer> = walmartPartlyConfigured(deps.env) || walmartCreds(deps.env)
    ? fetchWalmartOffer(barcode, deps.env, fetchImpl, now.getTime())
    : Promise.resolve(sampleOffer('walmart', barcode, zipCode));

  const [product, kroger, walmart] = await Promise.all([
    fetchOpenFoodFacts(barcode, fetchImpl),
    krogerPromise,
    walmartPromise,
  ]);

  const retailers = [kroger, walmart];
  const response: LookupResponse = {
    barcode,
    zipCode,
    fetchedAt: now.toISOString(),
    cached: false,
    notice: noticeFor(retailers),
    configured: {
      kroger: Boolean(krogerCreds(deps.env)),
      walmart: Boolean(walmartCreds(deps.env)),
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
