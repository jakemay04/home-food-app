import type { RetailerOffer } from './types.ts';

/**
 * Placeholder dollars used only when Kroger credentials are absent.
 * The numbers are a function of the barcode so a scan is stable, and they are
 * not a store price. Callers must keep mode set to "sample".
 */
export function samplePrices(barcode: string): { regular: number; sale: number | null } {
  const digits = barcode.replace(/\D/g, '');
  const seed = Number(digits.slice(-4)) || 1000;
  const regular = Math.round((1 + (seed % 650) / 100) * 100) / 100;
  if (seed % 2 !== 0) return { regular, sale: null };
  return { regular, sale: Math.round(regular * 0.85 * 100) / 100 };
}

export function sampleOffer(barcode: string, zipCode: string | null): RetailerOffer {
  const prices = samplePrices(barcode);
  const liveHint = zipCode
    ? ` A live price would use a Kroger store near ${zipCode}.`
    : ' Add a ZIP code to pick a Kroger store once credentials are set.';

  return {
    retailer: 'kroger',
    mode: 'sample',
    message: `Not a live Kroger price. Kroger credentials are not configured.${liveHint}`,
    errorKind: 'not_configured',
    productName: null,
    brand: null,
    size: null,
    regularPrice: prices.regular,
    salePrice: prices.sale,
    currency: 'USD',
    dealLabel: prices.sale != null ? 'Sample sale' : null,
    storeLabel: 'Sample Kroger price',
    productUrl: null,
    availability: null,
  };
}

export const SAMPLE_NOTICE =
  'Sample price. This is not a live Kroger price. Add Kroger credentials on the server to replace it.';
