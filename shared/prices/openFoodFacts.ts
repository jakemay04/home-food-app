import type { CatalogProduct } from './types.ts';

export const OPEN_FOOD_FACTS_USER_AGENT = 'SmartPantry/1.0 (student project; pantry barcode lookup)';

const EMPTY_PRODUCT: CatalogProduct = {
  found: false,
  name: null,
  brand: null,
  quantityLabel: null,
  imageUrl: null,
  source: 'none',
  message: null,
};

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Open Food Facts sometimes appends " e" for an estimated quantity. */
export function cleanQuantityLabel(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, ' ').replace(/\s+e$/i, '').trim();
  if (!cleaned || cleaned.length > 80) return null;
  return cleaned;
}

function httpsUrl(value: unknown): string | null {
  const url = text(value);
  if (!url || !url.startsWith('https://')) return null;
  return url;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Public barcode lookup. No API key.
 * https://openfoodfacts.github.io/documentation/docs/Product-Opener/v2/products/get-product-by-code/
 */
export async function fetchOpenFoodFacts(
  barcode: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CatalogProduct> {
  const url =
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json` +
    '?fields=code,product_name,product_name_en,brands,quantity,image_front_small_url,image_url';

  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        accept: 'application/json',
        'user-agent': OPEN_FOOD_FACTS_USER_AGENT,
      },
    });
  } catch {
    return {
      ...EMPTY_PRODUCT,
      message: 'Open Food Facts could not be reached. Type the product name instead.',
    };
  }

  if (response.status === 404) {
    return {
      ...EMPTY_PRODUCT,
      message: 'No Open Food Facts match for this barcode. You can still type the name.',
    };
  }

  if (!response.ok) {
    return {
      ...EMPTY_PRODUCT,
      message: 'Open Food Facts could not be reached. Type the product name instead.',
    };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      ...EMPTY_PRODUCT,
      message: 'Open Food Facts returned an unreadable product. Type the product name instead.',
    };
  }

  if (!isRecord(body) || body.status !== 1 || !isRecord(body.product)) {
    return {
      ...EMPTY_PRODUCT,
      message: 'No Open Food Facts match for this barcode. You can still type the name.',
    };
  }

  const product = body.product;
  const brand = text(product.brands)?.split(',')[0]?.trim() || null;
  const name = text(product.product_name_en) ?? text(product.product_name);

  return {
    found: Boolean(name || brand),
    name,
    brand,
    quantityLabel: cleanQuantityLabel(product.quantity),
    imageUrl: httpsUrl(product.image_front_small_url) ?? httpsUrl(product.image_url),
    source: 'open-food-facts',
    message: null,
  };
}
