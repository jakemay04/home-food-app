import type { RetailerId, RetailerOffer } from './types.ts';

/**
 * Placeholder dollars used only when that retailer's credentials are absent.
 * The numbers are a function of the barcode so a scan is stable, and they are
 * not a store price. Callers must keep mode set to "sample".
 */
export function samplePrices(barcode: string, retailer: RetailerId): { regular: number; sale: number | null } {
  const digits = barcode.replace(/\D/g, '');
  const seed = Number(digits.slice(-4)) || 1000;
  const regular = Math.round((1 + (seed % 650) / 100) * 100) / 100;
  const discounted = retailer === 'kroger' ? seed % 2 === 0 : seed % 2 === 1;
  if (!discounted) return { regular, sale: null };
  return { regular, sale: Math.round(regular * 0.85 * 100) / 100 };
}

export function sampleOffer(retailer: RetailerId, barcode: string, zipCode: string | null): RetailerOffer {
  const prices = samplePrices(barcode, retailer);
  const who = retailer === 'kroger' ? 'Kroger' : 'Walmart';
  const liveHint =
    retailer === 'kroger'
      ? zipCode
        ? ` A live price would use a Kroger store near ${zipCode}.`
        : ' Add a ZIP code to pick a Kroger store once credentials are set.'
      : ' A live price would be the Walmart.com online price.';

  return {
    retailer,
    mode: 'sample',
    message: `Not a live ${who} price. ${who} credentials are not configured.${liveHint}`,
    errorKind: 'not_configured',
    productName: null,
    brand: null,
    size: null,
    regularPrice: prices.regular,
    salePrice: prices.sale,
    currency: 'USD',
    dealLabel: prices.sale != null ? 'Sample sale' : null,
    storeLabel: retailer === 'kroger' ? 'Sample Kroger price' : 'Sample Walmart.com price',
    productUrl: null,
    availability: null,
  };
}

export const SAMPLE_NOTICE =
  'Sample prices. These are not live Kroger or Walmart prices. Add retailer credentials on the server to replace them.';
