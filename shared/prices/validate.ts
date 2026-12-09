import type { LookupResponse } from './types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isLookupResponse(value: unknown): value is LookupResponse {
  if (!isRecord(value) || typeof value.barcode !== 'string' || !isRecord(value.product)) return false;
  if (typeof value.product.found !== 'boolean' || !Array.isArray(value.retailers) || value.retailers.length !== 1) {
    return false;
  }
  const offer = value.retailers[0];
  if (!isRecord(offer)) return false;
  const modeOk = offer.mode === 'live' || offer.mode === 'sample' || offer.mode === 'unavailable';
  return modeOk && offer.retailer === 'kroger';
}
