/** Shared contract for the lookup-barcode edge function and the mobile app. */

export type RetailerId = 'kroger' | 'walmart';

export type PriceMode = 'live' | 'sample' | 'unavailable';

/**
 * Why a retailer card has no live price.
 * `not_configured` is used for sample cards and for a half-finished secret setup.
 */
export type PriceErrorKind =
  | 'not_configured'
  | 'needs_zip'
  | 'no_store'
  | 'not_listed'
  | 'no_price'
  | 'upstream';

export type RetailerOffer = {
  retailer: RetailerId;
  mode: PriceMode;
  /** Set when the card is sample or unavailable. Null for an ordinary live price. */
  message: string | null;
  errorKind: PriceErrorKind | null;
  productName: string | null;
  brand: string | null;
  size: string | null;
  regularPrice: number | null;
  salePrice: number | null;
  currency: 'USD';
  /** Sale, Clearance, Rollback, Special buy, or Sample sale. */
  dealLabel: string | null;
  storeLabel: string | null;
  productUrl: string | null;
  availability: string | null;
};

export type CatalogProduct = {
  found: boolean;
  name: string | null;
  brand: string | null;
  quantityLabel: string | null;
  imageUrl: string | null;
  source: 'open-food-facts' | 'none';
  message: string | null;
};

export type LookupResponse = {
  barcode: string;
  zipCode: string | null;
  fetchedAt: string;
  cached: boolean;
  /** Null when every price on this response is live or simply unavailable. */
  notice: string | null;
  configured: { kroger: boolean; walmart: boolean };
  product: CatalogProduct;
  retailers: RetailerOffer[];
};

export type RetailerEnv = {
  krogerClientId?: string;
  krogerClientSecret?: string;
  /** Defaults to https://api.kroger.com/v1 */
  krogerApiBase?: string;
  walmartConsumerId?: string;
  walmartPrivateKey?: string;
  /** Defaults to 1. */
  walmartKeyVersion?: string;
  walmartPublisherId?: string;
  /** Defaults to the Affiliate Product API v2 base. */
  walmartApiBase?: string;
};

export type PriceCache = {
  get(cacheKey: string): Promise<{ payload: LookupResponse; fetchedAt: number } | null>;
  set(cacheKey: string, payload: LookupResponse, fetchedAt: number): Promise<void>;
};
